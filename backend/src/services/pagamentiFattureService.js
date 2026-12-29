// Riconoscimento data di incasso fatture da un CSV esportato dall'home banking. Ogni banca
// ha intestazioni colonna diverse: invece di un profilo per banca, si invia a Gemini (con
// fallback automatico in cascata su Claude poi Groq se la quota Gemini è esaurita) SOLO
// l'elenco dei nomi colonna (mai righe/importi/causali reali) per farsi dire quali indici
// contengono data/importo/descrizione, poi il file viene parsato in locale col mapping ottenuto.
// Il mapping è salvato su disco per intestazione (vedi createHash su nomi colonna normalizzati):
// stesso export banca → stesso mapping riusato, AI richiamata solo se l'elenco colonne non è
// mai stato visto prima.
import { createHash } from 'node:crypto';
import { readJson, writeJson } from '../lib/jsonStore.js';
import { parseCsv } from '../lib/csv.js';
import {
  leggiGroqApiKey, leggiGroqModello, salvaGroqModello,
  leggiClaudeApiKey, leggiClaudeModello, salvaClaudeModello, leggiClaudeWorkspaceId,
} from './envService.js';
import { chiamaAI } from './aiRouterService.js';
import { METODI_INCASSO } from '../lib/metodiIncasso.js';
import { listMesiFatturati, getInvoice, saveInvoice, arricchisciStatoPagamento } from './invoiceService.js';

const FILE_MAPPING = 'pagamentiMappingColonne.json';

export function firmaIntestazioni(intestazioni) {
  const normalizzate = intestazioni.map((i) => String(i).trim().toLowerCase()).join('|');
  return createHash('sha256').update(normalizzate).digest('hex');
}

// Estratto conto: un movimento per riga.
const righeBanca = (testo) => parseCsv(testo, { multiriga: false });
export const intestazioniCsv = (testo) => righeBanca(testo)[0] ?? [];

function promptMapping(intestazioni) {
  return `Queste sono le intestazioni colonna di un file CSV esportato da un home banking italiano:
${JSON.stringify(intestazioni)}

Indica l'indice (0-based) della colonna data operazione, quella descrizione/causale, e quella
dell'importo dell'ACCREDITO (incasso, denaro ricevuto — mai un addebito/uscita).

Se l'importo è su un'UNICA colonna con segno (es. "Importo": +150,00 o -50,00), rispondi con
"colonnaImporto". Se invece il file ha colonne SEPARATE per entrate e uscite (es. "Entrate"/"Uscite",
"Dare"/"Avere", "Accrediti"/"Addebiti"), rispondi con "colonnaEntrate" = indice della colonna
entrate/accrediti, e NON includere "colonnaImporto".

Rispondi SOLO con un oggetto JSON valido (nessun testo, nessun markdown), uno di questi due formati:
{"colonnaData": 0, "colonnaImporto": 2, "colonnaDescrizione": 1}
{"colonnaData": 0, "colonnaEntrate": 3, "colonnaDescrizione": 4}`;
}

// Le API Gemini/Claude/Groq restituiscono errori come JSON ({error:{message:"..."}})
// o varianti simili: estrae solo il messaggio leggibile invece di mostrare il JSON grezzo.
function estraiMessaggioErrore(testoErrore) {
  try {
    const dati = JSON.parse(testoErrore);
    return dati.error?.message || testoErrore;
  } catch {
    return testoErrore;
  }
}

function estraiEValidaMapping(testo, fonte) {
  const inizio = testo.indexOf('{');
  const fine = testo.lastIndexOf('}');
  if (inizio === -1 || fine === -1) throw new Error(`Risposta ${fonte} senza oggetto JSON riconoscibile`);
  const mapping = JSON.parse(testo.slice(inizio, fine + 1));
  const importoValido = Number.isInteger(mapping.colonnaImporto) || Number.isInteger(mapping.colonnaEntrate);
  if (!Number.isInteger(mapping.colonnaData) || !Number.isInteger(mapping.colonnaDescrizione) || !importoValido) {
    throw new Error(`Mapping colonne restituito da ${fonte} incompleto`);
  }
  return mapping;
}

async function chiediMapping(intestazioni) {
  const { testo, fonte } = await chiamaAI(promptMapping(intestazioni), { reasoningEffortGroq: 'low' });
  return estraiEValidaMapping(testo, fonte);
}

// Verifica il modello Groq scelto dall'utente con una chiamata reale, e lo salva solo se funziona.
export async function verificaESalvaModelloGroq(modello) {
  const apiKey = await leggiGroqApiKey();
  if (!apiKey) throw new Error('GROQ_API_KEY non configurata (Impostazioni → AI → Groq AI)');
  const risposta = await fetch('https://api.groq.com/openai/v1/chat/completions', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${apiKey}` },
    body: JSON.stringify({ model: modello, messages: [{ role: 'user', content: 'Rispondi solo con: OK' }] }),
  });
  if (!risposta.ok) throw new Error(`Verifica fallita: ${estraiMessaggioErrore(await risposta.text())}`);
  await salvaGroqModello(modello);
}

// Verifica il modello Claude scelto dall'utente con una chiamata reale, e lo salva solo se funziona.
export async function verificaESalvaModelloClaude(modello) {
  const apiKey = await leggiClaudeApiKey();
  if (!apiKey) throw new Error('CLAUDE_API_KEY non configurata (Impostazioni → AI → Claude AI)');
  const workspaceId = await leggiClaudeWorkspaceId();
  const risposta = await fetch('https://api.anthropic.com/v1/messages', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      'x-api-key': apiKey,
      'anthropic-version': '2023-06-01',
      ...(workspaceId ? { 'anthropic-workspace-id': workspaceId } : {}),
    },
    body: JSON.stringify({ model: modello, max_tokens: 16, messages: [{ role: 'user', content: 'Rispondi solo con: OK' }] }),
  });
  if (!risposta.ok) throw new Error(`Verifica fallita: ${estraiMessaggioErrore(await risposta.text())}`);
  await salvaClaudeModello(modello);
}

// Riusa il mapping già salvato per la stessa intestazione; solo se mai vista chiama Gemini
// e salva il risultato per i prossimi import con lo stesso layout file.
export async function rilevaMappingColonne(intestazioni, rigaIntestazione) {
  const firma = firmaIntestazioni(intestazioni);
  const salvati = await readJson(FILE_MAPPING, {});
  if (salvati[firma]) return salvati[firma];
  // Mappature salvate quando l'intestazione era divisa solo sulle virgole: valgono solo se ogni indice
  // esiste tra le colonne lette ora, altrimenti si richiede una mappatura nuova.
  if (rigaIntestazione !== undefined) {
    const precedente = salvati[firmaIntestazioni(rigaIntestazione.split(',').map((c) => c.trim().replace(/^"|"$/g, '')))];
    const usate = precedente && [precedente.colonnaData, precedente.colonnaDescrizione, precedente.colonnaEntrate ?? precedente.colonnaImporto];
    if (usate?.every((i) => Number.isInteger(i) && i >= 0 && i < intestazioni.length)) return precedente;
  }

  const mapping = await chiediMapping(intestazioni);
  salvati[firma] = mapping;
  await writeJson(FILE_MAPPING, salvati);
  return mapping;
}

// Formato italiano (1.234,56) o con punto decimale (1234.56, 1,234.56). Con entrambi i separatori
// il decimale è l'ultimo; un separatore ripetuto, o un solo punto seguito da tre cifre, sono migliaia.
export function parseImporto(valore) {
  const pulito = String(valore).replace(/[^\d.,-]/g, '');
  const punto = pulito.lastIndexOf('.');
  const virgola = pulito.lastIndexOf(',');
  let decimale = Math.max(punto, virgola);
  if (punto < 0 || virgola < 0) {
    const ripetuto = pulito.search(/[.,]/) !== decimale;
    if (ripetuto || /^-?[1-9]\d{0,2}\.\d{3}$/.test(pulito)) decimale = -1;
  }
  const cifre = (t) => t.replace(/[.,]/g, '');
  return Number(decimale < 0 ? cifre(pulito) : `${cifre(pulito.slice(0, decimale))}.${pulito.slice(decimale + 1)}`);
}

export function parseData(valore) {
  const testo = String(valore).trim();
  const italiana = testo.match(/^(\d{1,2})\/(\d{1,2})\/(\d{4})$/);
  if (italiana) return `${italiana[3]}-${italiana[2].padStart(2, '0')}-${italiana[1].padStart(2, '0')}`;
  if (/^\d{4}-\d{2}-\d{2}/.test(testo)) return testo.slice(0, 10);
  return null;
}

// Righe di saldo del conto, non movimenti: solo la dicitura (con eventuale qualifica e data). Una
// causale che continua con altro ("Saldo fattura n. 12") è un incasso e va proposta.
const RIGA_SALDO_CONTO = /^saldo(\s+(iniziale|finale|contabile|disponibile|liquido|precedente|attuale|progressivo))?(\s+(del\s+)?(conto|c\/c))?(\s+(al|alla data del))?(\s+\d{1,2}[./-]\d{1,2}[./-]\d{2,4})?\s*:?$/i;

// Estrae i movimenti (solo accrediti: importo positivo, un pagamento fattura è sempre
// un accredito sul conto) da un CSV con intestazione, usando il mapping colonne rilevato.
export function estraiMovimentiDaCsv(testoCsv, mapping) {
  const [, ...righe] = righeBanca(testoCsv);
  const movimenti = [];
  const indiceImporto = Number.isInteger(mapping.colonnaEntrate) ? mapping.colonnaEntrate : mapping.colonnaImporto;
  for (const cella of righe) {
    const descrizione = cella[mapping.colonnaDescrizione] || '';
    if (RIGA_SALDO_CONTO.test(descrizione.trim())) continue;
    const data = parseData(cella[mapping.colonnaData]);
    const importo = parseImporto(cella[indiceImporto]);
    if (!data || !Number.isFinite(importo) || importo <= 0) continue;
    movimenti.push({ data, importo: Number(importo.toFixed(2)), descrizione });
  }
  return movimenti;
}

// Fatture emesse con residuo da incassare (parziale o totale).
export async function fattureAperte() {
  const chiavi = await listMesiFatturati();
  const fatture = await Promise.all(chiavi.map((c) => getInvoice(c.anno, c.mese, c.clienteId)));
  return fatture.filter(Boolean).map(arricchisciStatoPagamento).filter((f) => f.residuo > 0);
}

// Propone per ogni movimento le fatture aperte capienti (residuo >= importo). Una fattura è
// preselezionata solo se il suo residuo coincide con l'importo ed è l'unica a coincidere: in ogni
// altro caso la scelta resta manuale. La fattura preselezionata va a un solo movimento (il più
// vecchio, se più movimenti coincidono); per gli altri resta selezionabile, in fondo all'elenco.
// Candidati ordinati per vicinanza |residuo - importo|; nessun abbinamento si salva senza conferma.
export async function proponiAbbinamenti(movimenti) {
  const aperte = await fattureAperte(); // già arricchite con .residuo
  const coincide = (f, m) => Math.abs(f.residuo - m.importo) < 0.005;
  const riservate = new Map(); // fattura -> indice del movimento che l'ha preselezionata
  const perData = movimenti.map((m, i) => i).sort((a, b) => String(movimenti[a].data).localeCompare(String(movimenti[b].data)));
  for (const i of perData) {
    const uguali = aperte.filter((f) => coincide(f, movimenti[i]));
    if (uguali.length === 1 && !riservate.has(uguali[0])) riservate.set(uguali[0], i);
  }
  const diAltri = (f, i) => Number(riservate.has(f) && riservate.get(f) !== i);
  const rif = (f) => ({ anno: f.anno, mese: f.mese, clienteId: f.clienteId, numero: f.numero });
  return movimenti.map((m, i) => {
    const candidate = aperte
      .filter((f) => m.importo <= f.residuo + 0.01) // +0.01: tolleranza floating point, non un margine di business
      .sort((a, b) => diAltri(a, i) - diAltri(b, i) || Math.abs(a.residuo - m.importo) - Math.abs(b.residuo - m.importo));
    const scelta = candidate.find((f) => riservate.get(f) === i);
    return {
      ...m,
      fattura: scelta ? rif(scelta) : null,
      ambiguo: !scelta && candidate.length > 0,
      candidati: candidate.length ? candidate.map((f) => ({ ...rif(f), residuo: f.residuo })) : undefined,
    };
  });
}

// Metodo proposto per una rata in euro o valuta: quello della fattura. «BTC» no: qui non c'è una transazione BTC.
const metodoDaFattura = ({ pagamento }) => (pagamento?.modalita !== 'BTC' && Object.hasOwn(METODI_INCASSO, pagamento?.modalita ?? '') ? { metodo: pagamento.modalita } : {});

// Registra un incasso (parziale o totale) in append a pagamenti[] — mai sovrascrittura.
// dataPagamento sul disco resta il valore grezzo precedente: viene ricalcolato come
// derivato (ultima rata) solo in lettura via arricchisciStatoPagamento.
export async function confermaPagamento(anno, mese, clienteId, dataPagamento, importo) {
  const fattura = await getInvoice(anno, mese, clienteId);
  if (!fattura) throw new Error('Fattura non trovata');
  if (!Number.isFinite(importo) || importo <= 0) throw new Error('Importo pagamento non valido');
  const arricchita = arricchisciStatoPagamento(fattura);
  fattura.pagamenti = [...arricchita.pagamenti, { data: dataPagamento, importo, ...metodoDaFattura(fattura) }];
  await saveInvoice(anno, mese, clienteId, fattura);
  return arricchisciStatoPagamento(fattura);
}

// Registra un incasso in BTC come rata: l'importo EUR è SEMPRE calcolato qui dal cambio
// dichiarato, mai accettato dal client, così il prospetto di cambio e l'EUR registrato
// non possono divergere.
export async function confermaPagamentoBtc(anno, mese, clienteId, dataPagamento, datiBtc) {
  const { txid, satoshi, cambioEurBtc, fonteCambio, dataOraCambio, indirizzoDestinatario } = datiBtc || {};
  if (!/^[0-9a-fA-F]{64}$/.test(txid || '')) throw new Error('TXID non valido (attesi 64 caratteri esadecimali)');
  if (!Number.isInteger(satoshi) || satoshi <= 0) throw new Error('Satoshi non valido');
  if (!Number.isFinite(cambioEurBtc) || cambioEurBtc <= 0) throw new Error('Cambio EUR/BTC non valido');
  if (!indirizzoDestinatario) throw new Error('Indirizzo di destinazione mancante');

  const fattura = await getInvoice(anno, mese, clienteId);
  if (!fattura) throw new Error('Fattura non trovata');
  const importo = Number(((satoshi / 1e8) * cambioEurBtc).toFixed(2));
  if (importo <= 0) throw new Error('Importo calcolato non valido');

  const arricchita = arricchisciStatoPagamento(fattura);
  fattura.pagamenti = [...arricchita.pagamenti, {
    data: dataPagamento,
    importo,
    btc: { txid, satoshi, cambioEurBtc, fonteCambio, dataOraCambio, indirizzoDestinatario },
  }];
  await saveInvoice(anno, mese, clienteId, fattura);
  return arricchisciStatoPagamento(fattura);
}

// Registra un incasso in valuta estera come rata: l'importo EUR è calcolato qui dal cambio
// dichiarato (stesso pattern di confermaPagamentoBtc). Il cambio è "quantità di valuta per 1 euro"
// (convenzione Banca d'Italia): importoValuta / cambio = euro.
export async function confermaPagamentoValuta(anno, mese, clienteId, dataPagamento, datiValuta) {
  const { codiceValuta, importoValuta, cambio, fonte, dataQuotazione } = datiValuta || {};
  const codice = (codiceValuta ?? '').toUpperCase();
  if (!codice || codice.length !== 3) throw new Error('Codice valuta non valido (attesi 3 caratteri ISO)');
  if (codice === 'EUR') throw new Error('Per incassi in EUR usa il modulo pagamento standard');
  if (!Number.isFinite(importoValuta) || importoValuta <= 0) throw new Error('Importo in valuta non valido');
  if (!Number.isFinite(cambio) || cambio <= 0) throw new Error('Cambio non valido');

  const fattura = await getInvoice(anno, mese, clienteId);
  if (!fattura) throw new Error('Fattura non trovata');
  const importo = Number((importoValuta / cambio).toFixed(2));
  if (importo <= 0) throw new Error('Importo calcolato in EUR non valido');

  const arricchita = arricchisciStatoPagamento(fattura);
  fattura.pagamenti = [...arricchita.pagamenti, {
    data: dataPagamento,
    importo,
    valuta: { codice, importoValuta, cambio, fonte, dataQuotazione },
    ...metodoDaFattura(fattura),
  }];
  await saveInvoice(anno, mese, clienteId, fattura);
  return arricchisciStatoPagamento(fattura);
}

// Corregge il metodo di una rata già registrata; vuoto lo toglie (l'export torna a dedurlo).
export async function impostaMetodoPagamento(anno, mese, clienteId, indice, metodo) {
  const togli = metodo === undefined || metodo === null || metodo === '';
  if (!togli && !(typeof metodo === 'string' && Object.hasOwn(METODI_INCASSO, metodo))) throw new Error('Metodo di incasso non valido');
  const fattura = await getInvoice(anno, mese, clienteId);
  if (!fattura) throw new Error('Fattura non trovata');
  const { pagamenti } = arricchisciStatoPagamento(fattura);
  const rata = pagamenti[indice];
  if (!rata) throw new Error('Pagamento non trovato');
  if (rata.btc) throw new Error('Incasso in BTC: il metodo è Bitcoin e non si cambia');
  if (metodo === 'BTC') throw new Error('Bitcoin si indica solo con «Registra incasso in BTC», che salva la transazione');
  const { metodo: _precedente, ...resto } = rata;
  fattura.pagamenti = pagamenti.map((p, i) => (i === indice ? { ...resto, ...(!togli && { metodo }) } : p));
  await saveInvoice(anno, mese, clienteId, fattura);
  return arricchisciStatoPagamento(fattura);
}

// Elimina un pagamento registrato (solo cancellazione, non editing — vedi piano §7).
export async function eliminaPagamento(anno, mese, clienteId, indice) {
  const fattura = await getInvoice(anno, mese, clienteId);
  if (!fattura) throw new Error('Fattura non trovata');
  const arricchita = arricchisciStatoPagamento(fattura);
  if (indice < 0 || indice >= arricchita.pagamenti.length) throw new Error('Pagamento non trovato');
  fattura.pagamenti = arricchita.pagamenti.filter((_, i) => i !== indice);
  await saveInvoice(anno, mese, clienteId, fattura);
  return arricchisciStatoPagamento(fattura);
}

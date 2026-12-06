// Import automatico transazioni BTC (FP-014).
// Interroga SOLO gli indirizzi di config.walletBtc[] su due explorer Esplora-compatibili (mempool.space,
// blockstream.info) e confronta le risposte. Non registra mai nulla da sé: produce proposte in
// data/btcImportProposte.json (gitignored con backend/data/) che l'utente conferma o scarta.
// Stesso pattern setInterval di reminderService.js: rilegge la config a ogni giro.
import { randomUUID } from 'node:crypto';
import { readJson, writeJson } from '../lib/jsonStore.js';
import { logger } from '../lib/logger.js';
import { notifica } from '../lib/notifier.js';
import { aggiungiIngresso, aggiungiUscita, leggiMovimenti, dataUltimaGiacenza } from './movimentiBtcService.js';
import { costruisciLotti } from './lottiBtcService.js';
import { getConfig, saveConfig } from './configService.js';

export const FILE_PROPOSTE = 'btcImportProposte.json';
const FILE = FILE_PROPOSTE;
const TIMEOUT_MS = 10_000;
const TENTATIVI = 3;
const HEX64 = /^[0-9a-fA-F]{64}$/;
const INDIRIZZO = /^[a-zA-Z0-9]{14,100}$/;

// ── Rete: timeout, backoff esponenziale, validazione schema ─────────────────

const attendi = (ms) => new Promise((r) => setTimeout(r, ms));

// Riprova solo su errori temporanei (rete, timeout, 429, 5xx); un 4xx è definitivo.
export async function fetchConRetry(url, { fetchFn = fetch, timeoutMs = TIMEOUT_MS, attesaMs = 500 } = {}) {
  let ultimo;
  for (let n = 0; n < TENTATIVI; n++) {
    if (n > 0) await attendi(attesaMs * 2 ** (n - 1));
    try {
      const res = await fetchFn(url, { signal: AbortSignal.timeout(timeoutMs) });
      if (res.ok) return res;
      ultimo = new Error(`HTTP ${res.status}`);
      if (res.status !== 429 && res.status < 500) throw Object.assign(ultimo, { definitivo: true });
    } catch (err) {
      if (err.definitivo) throw err;
      ultimo = err;
    }
  }
  throw ultimo;
}

function txValida(tx) {
  return tx && typeof tx === 'object' && HEX64.test(tx.txid ?? '')
    && Array.isArray(tx.vin) && Array.isArray(tx.vout)
    && typeof tx.status?.confirmed === 'boolean'
    && Number.isInteger(tx.fee ?? 0)
    && tx.vout.every((o) => Number.isInteger(o.value))
    && tx.vin.every((i) => !i.prevout || Number.isInteger(i.prevout.value));
}

// Una pagina di transazioni di un indirizzo. Senza `dopoTxid` è la più recente (comprende le non confermate); con `dopoTxid`
// sono le confermate subito più vecchie di quella (Esplora: `/txs/chain/{ultimo txid}`, 25 per pagina). Pagina vuota = storico finito.
export async function paginaTxIndirizzo(base, indirizzo, dopoTxid, opts) {
  const percorso = dopoTxid ? `/txs/chain/${dopoTxid}` : '/txs';
  if (dopoTxid && !HEX64.test(dopoTxid)) throw new Error('Cursore non valido');
  const res = await fetchConRetry(`${base}/address/${encodeURIComponent(indirizzo)}${percorso}`, opts);
  const dati = await res.json();
  if (!Array.isArray(dati) || !dati.every(txValida)) throw new Error('Risposta del provider non valida');
  return dati;
}

// Più pagine solo se serve: con `opts.noti` (txid già registrati o proposti) si scende finché una pagina non ne contiene uno
// già noto, così un wallet con più di 25 nuove transazioni tra due controlli non ne perde. Senza `noti` (nulla di registrato) o
// con `maxPagine` 1 resta la sola prima pagina: lo storico lungo non si legge dal polling.
const MAX_PAGINE_POLLING = 4;
async function txIndirizzoPagine(base, indirizzo, opts) {
  const noti = opts.noti;
  const maxPagine = noti?.size ? (opts.maxPagine ?? 1) : 1;
  const viste = new Map();
  let cursore = null;
  for (let n = 0; n < maxPagine; n++) {
    const pagina = await paginaTxIndirizzo(base, indirizzo, cursore, opts);
    for (const tx of pagina) viste.set(tx.txid, tx);
    const confermate = pagina.filter((t) => t.status.confirmed);
    if (!confermate.length || pagina.some((t) => noti?.has(t.txid.toLowerCase()))) break;
    if (n === maxPagine - 1 && maxPagine > 1) opts.avvisi?.push(`${indirizzo.slice(0, 10)}…: oltre ${maxPagine * 25} transazioni nuove, le più vecchie non sono state lette`);
    cursore = confermate[confermate.length - 1].txid;
  }
  return [...viste.values()];
}

export async function altezzaTip(base, opts) {
  const n = Number(await (await fetchConRetry(`${base}/blocks/tip/height`, opts)).text());
  if (!Number.isInteger(n) || n <= 0) throw new Error('Altezza blocchi non valida');
  return n;
}

// ── Nucleo puro ─────────────────────────────────────────────────────────────

// Impronta dei soli dati economici: se due provider differiscono, la tx è discordante.
const impronta = (tx) => JSON.stringify([
  tx.fee ?? 0,
  tx.vin.map((i) => [i.txid, i.vout, i.prevout?.scriptpubkey_address, i.prevout?.value]),
  tx.vout.map((o) => [o.scriptpubkey_address, o.value]),
]);

// Tipo stimato di un ingresso dai soli dati della tx (nessuna chiamata in più). Solo un suggerimento:
// la blockchain non dice il motivo del pagamento, quindi la conferma resta dell'utente.
const SOGLIA_PAGAMENTO_MULTIPLO = 5;
function stimaTipoIngresso(tx, nostro) {
  if (tx.vin.some((i) => i.is_coinbase)) return { tipoEuristico: 'mining', avvisi: [] };
  const destinatari = new Set(tx.vout.map((o) => o.scriptpubkey_address).filter((a) => a && !nostro(a))).size;
  return destinatari >= SOGLIA_PAGAMENTO_MULTIPLO
    ? { tipoEuristico: 'acquisto', avvisi: ['Pagamento a molti destinatari: tipico di un prelievo da exchange, quindi probabile acquisto. Verifica.'] }
    : { avvisi: [] };
}

// Effetto netto di una tx sul wallet (tutti gli indirizzi configurati insieme).
// Con input nostri è un'uscita (al netto del resto); altrimenti un ingresso. Restituisce null
// se non cambia il saldo (consolidamento tra indirizzi propri).
export function analizzaTx(tx, indirizzi) {
  const nostro = (a) => indirizzi.has(a);
  const ricevuti = tx.vout.filter((o) => nostro(o.scriptpubkey_address)).reduce((s, o) => s + o.value, 0);
  const inviati = tx.vin.filter((i) => nostro(i.prevout?.scriptpubkey_address)).reduce((s, i) => s + i.prevout.value, 0);
  // Controparte (mittente per un ingresso, primo destinatario esterno per un'uscita): solo informativa.
  const mittente = tx.vin.map((i) => i.prevout?.scriptpubkey_address).find((a) => a && !nostro(a));
  const destinatario = tx.vout.map((o) => o.scriptpubkey_address).find((a) => a && !nostro(a));
  if (inviati === 0) {
    if (ricevuti <= 0) return null;
    const { tipoEuristico, avvisi } = stimaTipoIngresso(tx, nostro);
    return { direzione: 'ingresso', satoshi: ricevuti, ...(mittente ? { controparte: mittente } : {}), ...(tipoEuristico ? { tipoEuristico } : {}), avvisi };
  }
  const tuttiNostri = tx.vin.every((i) => nostro(i.prevout?.scriptpubkey_address));
  const fee = tuttiNostri ? (tx.fee ?? 0) : 0;
  const satoshi = inviati - ricevuti - fee;
  if (satoshi <= 0) return null;
  const haEsterni = tx.vout.some((o) => !nostro(o.scriptpubkey_address));
  return {
    direzione: 'uscita',
    satoshi,
    ...(destinatario ? { controparte: destinatario } : {}),
    ...(fee ? { feeSatoshi: fee } : {}),
    avvisi: haEsterni
      ? ['Output verso indirizzi non configurati: se uno è il resto del tuo wallet, l\'importo uscito potrebbe essere inferiore. Verifica prima di confermare.']
      : [],
  };
}

const dataDa = (blockTime) => new Date(blockTime * 1000).toISOString().slice(0, 10);

// Scarta conferme insufficienti, tx già registrate (txid noti) e già proposte/scartate/confermate.
export function filtraTransazioni(candidati, { confermeMinime, txidNoti = new Set(), proposteEsistenti = [] }) {
  const giaViste = new Set(proposteEsistenti.map((p) => p.id));
  return candidati.filter((c) => c.conferme >= confermeMinime
    && !txidNoti.has(c.txid.toLowerCase())
    && !giaViste.has(c.id));
}

// Confronta i provider tx per tx. `risposte` = [{ provider, tip, perIndirizzo: Map<indirizzo, tx[]> }]
// per i soli provider raggiungibili. Pura: testabile senza rete.
export function unisciRisposte(risposte, indirizzi) {
  const perTx = new Map(); // txid -> [{ provider, tip, tx }]
  for (const { provider, tip, perIndirizzo } of risposte) {
    const viste = new Set();
    for (const txs of perIndirizzo.values()) {
      for (const tx of txs) {
        if (viste.has(tx.txid)) continue;
        viste.add(tx.txid);
        if (!perTx.has(tx.txid)) perTx.set(tx.txid, []);
        perTx.get(tx.txid).push({ provider, tip, tx });
      }
    }
  }
  const candidati = [];
  const discordanti = [];
  for (const [txid, versioni] of perTx) {
    if (new Set(versioni.map((v) => impronta(v.tx))).size > 1) { discordanti.push(txid); continue; }
    const effetto = analizzaTx(versioni[0].tx, indirizzi);
    if (!effetto) continue;
    const conferme = Math.min(...versioni.map(({ tip, tx }) => (tx.status.confirmed ? tip - tx.status.block_height + 1 : 0)));
    const unaFonte = versioni.length < 2;
    const { tx } = versioni[0];
    candidati.push({
      id: `PRP-${txid.slice(0, 16)}-${effetto.direzione}`,
      txid,
      ...effetto,
      avvisi: [...effetto.avvisi, ...(unaFonte ? ['Confermata da un solo provider.'] : [])],
      data: tx.status.confirmed ? dataDa(tx.status.block_time) : null,
      ora: tx.status.confirmed ? new Date(tx.status.block_time * 1000).toISOString() : null,
      conferme,
      providers: versioni.map((v) => v.provider),
      unaFonte,
    });
  }
  return { candidati, discordanti };
}

// ── Rete → candidati ────────────────────────────────────────────────────────

// Per ogni indirizzo configurato interroga entrambi i provider (cross-check). Un provider
// irraggiungibile non blocca: le tx vengono proposte con `unaFonte`. Una tx con dati diversi
// tra i provider è `discordante` e non viene proposta. Per indirizzo si legge la prima pagina e, nel polling,
// le successive finché non compare una tx già nota (tetto MAX_PAGINE_POLLING).
export async function controllaIndirizzi(config, opts = {}) {
  const cfg = config.importBtc;
  const indirizzi = [...new Set((config.walletBtc ?? []).map((w) => w.indirizzo).filter((a) => INDIRIZZO.test(a ?? '')))];
  if (!indirizzi.length) return { candidati: [], discordanti: [], errori: [] };
  const providers = [...new Set([cfg.urlPrimario, cfg.urlFallback].filter(Boolean).map((u) => u.replace(/\/+$/, '')))];
  const errori = [];
  const risposte = [];
  for (const provider of providers) {
    try {
      const tip = await altezzaTip(provider, opts);
      const perIndirizzo = new Map();
      for (const a of indirizzi) perIndirizzo.set(a, await txIndirizzoPagine(provider, a, opts));
      risposte.push({ provider, tip, perIndirizzo });
    } catch (err) {
      errori.push(`${provider}: ${err.message}`);
    }
  }
  if (!risposte.length) return { candidati: [], discordanti: [], errori };
  return { ...unisciRisposte(risposte, new Set(indirizzi)), errori };
}

// ── Persistenza proposte ────────────────────────────────────────────────────

const vuoto = () => ({ proposte: [], ultimoControllo: null, ultimoErrore: null });

export async function leggiProposte() {
  return { ...vuoto(), ...(await readJson(FILE, {})) };
}

// Lotto di import: lo stesso id per tutte le proposte di un giro di polling o di un file, poi copiato sui movimenti confermati.
export const nuovoIdImport = (tipo) => `IMP-${tipo}-${Date.now()}-${randomUUID().slice(0, 6)}`;

// Una sola lettura-modifica-scrittura di btcImportProposte.json alla volta: due conferme parallele della stessa proposta
// (doppio clic) non creano due movimenti, e un giro di polling non sovrascrive una conferma.
let coda = Promise.resolve();
export function inSerieProposte(fn) {
  const p = coda.then(fn);
  coda = p.catch(() => {});
  return p;
}

export const salvaProposte = (nuove, meta = {}) => inSerieProposte(async () => {
  const dati = await leggiProposte();
  // Controllo ripetuto qui dentro: due giri di polling in parallelo hanno filtrato sullo stesso stato.
  const presenti = new Set(dati.proposte.map((p) => p.id));
  nuove = nuove.filter((p) => !presenti.has(p.id) && presenti.add(p.id));
  const adesso = new Date().toISOString();
  dati.proposte.push(...nuove.map((p) => ({ fonte: 'import-polling', ...p, stato: 'proposta', creataIl: adesso })));
  await writeJson(FILE, { ...dati, ...meta });
  return nuove; // solo quelle aggiunte davvero: l'esito mostrato all'utente le conta da qui
});

// Proposte salvate prima dei campi `controparte` e `ora`: li completa dai candidati dello stesso giro (stesso id).
export const completaControparte = (candidati) => inSerieProposte(async () => {
  const dati = await leggiProposte();
  const perId = new Map(candidati.map((c) => [c.id, c]));
  let n = 0;
  for (const p of dati.proposte) {
    const c = perId.get(p.id);
    if (!c) continue;
    let toccata = false;
    if (!p.controparte && c.controparte) { p.controparte = c.controparte; toccata = true; }
    if (!p.ora && c.ora) { p.ora = c.ora; toccata = true; }
    if (toccata) n++;
  }
  if (n) await writeJson(FILE, dati);
  return n;
});

async function aggiornaProposta(id, daStato, modifica) {
  const dati = await leggiProposte();
  const p = dati.proposte.find((x) => x.id === id);
  if (!p) throw new Error(`Proposta non trovata: ${id}`);
  if (!daStato.includes(p.stato)) throw new Error(`Proposta già ${p.stato}`);
  Object.assign(p, modifica);
  await writeJson(FILE, dati);
  return p;
}

// Conferma: la proposta diventa un ingresso o un'uscita. Il controvalore EUR non è sulla
// blockchain: lo fornisce l'utente (`costoEur` per gli ingressi, `ricavoEur` per le uscite).
// L'associazione a una rata di fattura resta il flusso manuale esistente (FatturaView).
export const confermaProposta = (id, dati = {}) => inSerieProposte(async () => {
  const { proposte } = await leggiProposte();
  const p = proposte.find((x) => x.id === id);
  if (!p) throw new Error(`Proposta non trovata: ${id}`);
  if (p.stato !== 'proposta') throw new Error(`Proposta già ${p.stato}`);
  if (!p.data) throw new Error('Transazione non ancora confermata: manca la data');
  const base = {
    data: p.data, satoshi: p.satoshi, txid: p.txid, note: dati.note, exchange: dati.exchange ?? p.exchange,
    idImport: p.idImport, origine: { fonte: p.fonte ?? 'import-polling', ...p.origine },
  };
  const tipo = dati.tipo ?? p.tipoSuggerito ?? 'vendita';
  const esito = p.direzione === 'ingresso'
    ? await aggiungiIngresso({ ...base, tipo: dati.tipo ?? p.tipoSuggerito ?? 'ricevuto', costoEur: dati.costoEur ?? p.valoreEur, custodia: dati.custodia })
    : await aggiungiUscita({
      ...base, tipo, ricavoEur: tipo === 'trasferimento' ? undefined : dati.ricavoEur ?? p.valoreEur, feeSatoshi: p.feeSatoshi,
      cambioEurBtc: dati.cambioEurBtc, fonteCambio: dati.fonteCambio, custodia: dati.custodia, fonte: p.fonte ?? 'import-polling',
    });
  await aggiornaProposta(id, ['proposta'], { stato: 'confermata', movimentoId: esito.movimento.id });
  return esito;
});

// ── Indirizzi noti ──────────────────────────────────────────────────────────
// La blockchain non dice se un ingresso è un acquisto: l'operatore etichetta una volta l'indirizzo
// (exchange, wallet proprio, persona) e le proposte con quella controparte ricevono il tipo suggerito.
export const CATEGORIE_NOTE = ['exchange', 'mio-wallet', 'persona'];
const TIPO_PER_CATEGORIA = {
  ingresso: { exchange: 'acquisto', persona: 'ricevuto' }, // ingresso da wallet proprio: nessun tipo adatto, solo etichetta
  uscita: { exchange: 'vendita', 'mio-wallet': 'trasferimento', persona: 'spesa' },
};

// Pura: aggiunge `controparteNota` e, se la proposta non ha già un tipo (file/exchange), `tipoSuggerito`.
export function arricchisciProposta(p, noti = [], esterne = {}) {
  // Etichetta dell'operatore sopra quella del servizio esterno.
  const nota = p.controparte && (noti.find((n) => n.indirizzo === p.controparte) ?? (esterne[p.controparte]?.categoria ? { ...esterne[p.controparte], indirizzo: p.controparte } : null));
  if (!nota) return p;
  const tipo = TIPO_PER_CATEGORIA[p.direzione]?.[nota.categoria];
  return { ...p, controparteNota: { etichetta: nota.etichetta, categoria: nota.categoria }, ...(tipo && !p.tipoSuggerito ? { tipoSuggerito: tipo } : {}) };
}

// Etichette di servizio esterno (opt-in, CryptoLabel): solo la categoria «exchange» è usata, le altre sono scartate.
// Una richiesta per indirizzo, risultato (anche negativo) in cache su disco; un errore transitorio ferma il giro senza cache.
const URL_ETICHETTE = 'https://cryptolabel.io/api/v1/address/bitcoin/';
const FILE_ETICHETTE = 'btcEtichetteEsterne.json';
const MAX_RICERCHE_PER_GIRO = 20;

export const leggiEtichetteEsterne = () => readJson(FILE_ETICHETTE, {});

export async function risolviEtichetteEsterne(controparti, config, { fetchFn = fetch, attesaMs } = {}) {
  const { etichetteEsterneAbilitate, etichetteEsterneAvviso } = config.importBtc ?? {};
  if (!etichetteEsterneAbilitate || !etichetteEsterneAvviso) return 0;
  const cache = await leggiEtichetteEsterne();
  const noti = new Set((config.indirizziNoti ?? []).map((n) => n.indirizzo));
  const da = [...new Set(controparti)].filter((a) => INDIRIZZO.test(a ?? '') && !(a in cache) && !noti.has(a)).slice(0, MAX_RICERCHE_PER_GIRO);
  let n = 0;
  for (const a of da) {
    try {
      const { entity } = await (await fetchConRetry(URL_ETICHETTE + a, { fetchFn, attesaMs })).json();
      cache[a] = entity?.category === 'exchange' ? { etichetta: String(entity.name ?? '').slice(0, 60), categoria: 'exchange' } : { categoria: null };
    } catch (err) {
      if (!err.definitivo) break; // rete giù o quota esaurita (429): riprova al giro dopo
      cache[a] = { categoria: null };
    }
    n++;
  }
  if (n) await writeJson(FILE_ETICHETTE, cache);
  return n;
}

export async function ricordaIndirizzo({ indirizzo, etichetta = '', categoria }) {
  if (!INDIRIZZO.test(indirizzo ?? '')) throw new Error('Indirizzo non valido');
  if (!CATEGORIE_NOTE.includes(categoria)) throw new Error('Categoria non valida');
  const noti = ((await getConfig()).indirizziNoti ?? []).filter((n) => n.indirizzo !== indirizzo);
  noti.push({ indirizzo, etichetta: String(etichetta).slice(0, 60), categoria });
  await saveConfig({ indirizziNoti: noti });
  return noti;
}

export const scartaProposta = (id) => inSerieProposte(() => aggiornaProposta(id, ['proposta'], { stato: 'scartata' }));
export const ripristinaProposta = (id) => inSerieProposte(() => aggiornaProposta(id, ['scartata'], { stato: 'proposta' }));

// ── Controllo completo e polling ────────────────────────────────────────────

export async function txidNoti() {
  const [lotti, { uscite }] = await Promise.all([costruisciLotti(), leggiMovimenti()]);
  return new Set([...lotti, ...uscite].map((m) => m.txid?.toLowerCase()).filter(Boolean));
}

export async function controllaOra(config, opts = {}) {
  const { proposte } = await leggiProposte();
  const registrati = await txidNoti();
  const noti = new Set([...registrati, ...proposte.map((p) => p.txid?.toLowerCase()).filter(Boolean)]);
  const avvisi = [];
  const { candidati, discordanti, errori } = await controllaIndirizzi(config, { maxPagine: MAX_PAGINE_POLLING, noti, avvisi, ...opts });
  await completaControparte(candidati);
  const nuove = filtraTransazioni(candidati, {
    confermeMinime: config.importBtc.confermeMinime, txidNoti: registrati, proposteEsistenti: proposte,
  });
  // ponytail: cutoff unico (giacenza più recente), senza attribuzione per wallet: avvisa, non scarta.
  const cutoff = await dataUltimaGiacenza();
  if (cutoff) {
    for (const n of nuove) {
      if (n.data && n.data <= cutoff) n.avvisi = [...n.avvisi, `Precedente o uguale alla giacenza dichiarata del ${cutoff.split('-').reverse().join('/')}: potrebbe essere già inclusa. Scartala se lo è.`];
    }
  }
  // Errore registrato solo se nessun provider ha risposto; un provider giù è già coperto da `unaFonte`.
  const nessunaRisposta = errori.length > 0 && candidati.length === 0 && discordanti.length === 0;
  await risolviEtichetteEsterne(nuove.map((n) => n.controparte).filter(Boolean), config);
  const idImport = nuovoIdImport('P');
  for (const n of nuove) n.idImport = idImport;
  const aggiunte = await salvaProposte(nuove, {
    ultimoControllo: new Date().toISOString(),
    ultimoErrore: nessunaRisposta ? errori.join('; ') : ([...new Set(avvisi)].join('; ') || null),
  });
  if (discordanti.length) logger.error('Import BTC: transazioni discordanti tra provider, non proposte', { discordanti });
  return { nuove: aggiunte, discordanti, errori };
}

let timerBtc = null;
let inCorso = false;

// Un giro: parte solo se abilitato, con avviso privacy accettato (gli indirizzi vanno a servizi terzi) e se è trascorso
// `intervalloMinuti` dall'ultimo controllo (persistito), così un cambio di intervallo o di abilitazione vale subito.
export async function controllaSeDovuto(getConfig) {
  const config = await getConfig();
  const { abilitato, avvisoPrivacyAccettato, intervalloMinuti } = config.importBtc ?? {};
  if (!abilitato || !avvisoPrivacyAccettato || !config.walletBtc?.length) return null;
  const { ultimoControllo } = await leggiProposte();
  if (ultimoControllo && Date.now() - Date.parse(ultimoControllo) < intervalloMinuti * 60_000) return null;
  const { nuove } = await controllaOra(config);
  if (nuove.length) notifica('Import BTC', `${nuove.length} nuove transazioni BTC da confermare`);
  return { nuove };
}

// Tick ogni minuto.
export function avviaPollingBtc(getConfig, tickMs = 60_000) {
  fermaPollingBtc();
  timerBtc = setInterval(async () => {
    if (inCorso) return;
    inCorso = true;
    try {
      await controllaSeDovuto(getConfig);
    } catch (err) {
      logger.error('Errore import BTC', { errore: err.message });
    } finally {
      inCorso = false;
    }
  }, tickMs);
}

export function fermaPollingBtc() {
  if (timerBtc) clearInterval(timerBtc);
  timerBtc = null;
}

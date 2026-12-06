// Ingressi manuali (BTC non da fatture) e uscite BTC, persistiti in data/movimentiBtc.json
// (gitignored con backend/data/). I lotti da fatture non passano di qui: sono derivati a runtime
// da pagamenti[].btc.
import { randomUUID } from 'node:crypto';
import { readJson, writeJson } from '../lib/jsonStore.js';
import { regoleAnno } from './regoleFiscaliService.js';

const FILE = 'movimentiBtc.json';
export const TIPI_INGRESSO = ['acquisto', 'ricevuto', 'mining'];
const TIPO_GIACENZA = 'saldo-iniziale';
export const TIPI_USCITA = ['vendita', 'spesa', 'trasferimento'];
const FONTI_USCITA = ['manuale', 'import-polling', 'import-file'];
// Le cessioni sono tassate dal registro solo da quest'anno: prima valeva un altro regime (franchigia 2.000 EUR).
export const ANNO_INIZIO_CRIPTO = 2026;

export const EXCHANGE_NOTI = ['binance', 'coinbase', 'kraken', 'onetrading'];
// fontiValoreMercato[anno] = { fonte } (prezzo recuperato) o { manuale: true } (inserito/corretto dall'utente).
// exchangeRiferimento: scelta esplicita dell'utente; null = si usa quello con più operazioni.
const vuoto = () => ({ ingressi: [], uscite: [], valoriMercato: {}, fontiValoreMercato: {}, exchangeRiferimento: null });

// Una sola lettura-modifica-scrittura di movimentiBtc.json alla volta nel processo: due inserimenti ravvicinati
// (o un inserimento durante un'altra operazione sul file) non si sovrascrivono.
let coda = Promise.resolve();
export function inSerieMovimenti(fn) {
  const p = coda.then(fn);
  coda = p.catch(() => {});
  return p;
}

export async function leggiMovimenti() {
  return { ...vuoto(), ...(await readJson(FILE, {})) };
}

function nuovoId(prefisso) {
  return `${prefisso}-${Date.now()}-${randomUUID().slice(0, 6)}`;
}

function errore(msg) {
  throw new Error(msg);
}

function validaComune(d, tipi) {
  if (!tipi.includes(d.tipo)) errore(`Tipo non valido: ${d.tipo}`);
  const dataOk = /^\d{4}-\d{2}-\d{2}$/.test(d.data ?? '') && !Number.isNaN(Date.parse(d.data))
    && new Date(d.data).toISOString().slice(0, 10) === d.data;
  if (!dataOk) errore('Data non valida (AAAA-MM-GG)');
  if (!Number.isInteger(d.satoshi) || d.satoshi <= 0) errore('Satoshi: intero > 0');
  if (d.txid != null && d.txid !== '' && !/^[0-9a-fA-F]{64}$/.test(d.txid)) errore('TXID: 64 caratteri esadecimali');
}

const numeroNonNegativo = (n) => typeof n === 'number' && Number.isFinite(n) && n >= 0;

// Avviso (non blocco): un movimento di un anno già chiuso potrebbe alterare cifre già dichiarate nei quadri RT/RW.
// Per un anno che il registro non calcola (prima del 2026 o senza regole cripto) nessuna cifra di quell'anno cambia:
// i BTC non spesi restano però nel saldo degli anni successivi.
async function avvisiAnno(data) {
  const anno = Number(data.slice(0, 4));
  if (anno >= new Date().getFullYear()) return [];
  let calcolato = anno >= ANNO_INIZIO_CRIPTO;
  if (calcolato) {
    try { calcolato = Boolean((await regoleAnno(anno)).cripto); } catch { /* senza pacchetto resta l'avviso prudente */ }
  }
  if (!calcolato) return [`Movimento del ${anno}: il registro non calcola plusvalenze e IVCA del ${anno}, quindi nessuna cifra di quell'anno cambia; se i BTC non sono stati spesi entrano nel saldo degli anni successivi.`];
  return [`Movimento del ${anno}: se la dichiarazione ${anno} è già compilata o l'imposta versata, plusvalenze e IVCA già dichiarate potrebbero cambiare.`];
}

function campiOpzionali(d, campi) {
  return Object.fromEntries(campi.filter((c) => d[c] != null && d[c] !== '').map((c) => [c, d[c]]));
}

// Tracciamento dell'import (chi ha creato il movimento, da quale file e riga): arriva anche dal corpo delle rotte,
// quindi solo chiavi note, tipi semplici e lunghezze limitate; le chiavi sconosciute si scartano.
const CHIAVI_ORIGINE = ['fonte', 'formato', 'nomeFile', 'riga', 'etichetta'];
function campiImport(d) {
  const out = {};
  if (d.idImport != null && d.idImport !== '') {
    if (typeof d.idImport !== 'string' || d.idImport.length > 80) errore('Identificativo import non valido');
    out.idImport = d.idImport;
  }
  if (d.origine == null) return out;
  if (typeof d.origine !== 'object' || Array.isArray(d.origine)) errore('Origine del movimento non valida');
  const origine = {};
  for (const k of CHIAVI_ORIGINE) {
    const v = d.origine[k];
    if (v == null || v === '') continue;
    if (k === 'riga' ? !Number.isInteger(v) || v < 1 : typeof v !== 'string') errore(`Origine del movimento non valida: ${k}`);
    origine[k] = k === 'riga' ? v : v.slice(0, 200);
  }
  if (origine.fonte && !FONTI_USCITA.includes(origine.fonte)) errore(`Fonte non valida: ${origine.fonte}`);
  if (Object.keys(origine).length) out.origine = origine;
  return out;
}

// Stesse regole dell'inserimento, riusabili su un movimento già salvato e modificato (giacenza compresa).
export function validaIngresso(d) {
  validaComune(d, d.tipo === TIPO_GIACENZA ? [TIPO_GIACENZA] : TIPI_INGRESSO);
  if (!numeroNonNegativo(d.costoEur)) errore('Costo EUR: numero >= 0');
}

// Quanti movimenti cadono in ogni anno (ingressi e uscite separati), per anno crescente. Pura: serve a mostrare
// prima dell'import in quali anni entrerebbero i movimenti, con le stesse parole della correzione guidata.
// `direzione`: 'ingresso' | 'uscita'; senza data valida il movimento non conta.
export function riepilogoPerAnno(movimenti) {
  const anni = new Map();
  for (const m of movimenti) {
    if (!/^\d{4}-\d{2}-\d{2}$/.test(m.data ?? '')) continue;
    const anno = Number(m.data.slice(0, 4));
    const r = anni.get(anno) ?? { anno, ingressi: 0, uscite: 0 };
    r[m.direzione === 'uscita' ? 'uscite' : 'ingressi']++;
    anni.set(anno, r);
  }
  return [...anni.values()].sort((a, b) => a.anno - b.anno).map((r) => ({ ...r, totale: r.ingressi + r.uscite }));
}

export function aggiungiIngresso(d) {
  return inSerieMovimenti(async () => {
    validaComune(d, TIPI_INGRESSO);
    if (!numeroNonNegativo(d.costoEur)) errore('Costo EUR: numero >= 0');
    const ingresso = {
      id: nuovoId('IN-MAN'),
      tipo: d.tipo,
      data: d.data,
      satoshi: d.satoshi,
      costoEur: d.costoEur,
      ...campiOpzionali(d, ['txid', 'indirizzo', 'custodia', 'exchange', 'note']),
      ...campiImport(d),
      fonte: 'manuale',
      creatoIl: new Date().toISOString(),
    };
    const mov = await leggiMovimenti();
    mov.ingressi.push(ingresso);
    await writeJson(FILE, mov);
    return { movimento: ingresso, avvisi: await avvisiAnno(ingresso.data) };
  });
}

// Giacenza dichiarata a mano (senza storico): un solo `saldo-iniziale` per wallet (`custodia`, senza
// distinzione di maiuscole; vuota = wallet non specificato). Se esiste già serve `modalita`:
// 'somma' (quantità e costo si sommano, vale la data più recente) o 'sovrascrivi'. Senza `modalita`
// restituisce `{ esistente }` e non scrive: la route risponde 409 e la UI chiede all'utente.
// Costo assente = 0 con `costoNonDocumentato`: le plusvalenze su questi BTC risultano piene.
const chiaveWallet = (c) => (c ?? '').trim().toLowerCase();

export function dichiaraGiacenza(d, modalita) {
  return inSerieMovimenti(async () => {
    validaComune({ ...d, tipo: TIPO_GIACENZA }, [TIPO_GIACENZA]);
    if (d.costoEur != null && d.costoEur !== '' && !numeroNonNegativo(d.costoEur)) errore('Costo EUR: numero >= 0');
    if (modalita != null && !['somma', 'sovrascrivi'].includes(modalita)) errore(`Modalità non valida: ${modalita}`);
    const mov = await leggiMovimenti();
    const esistente = mov.ingressi.find((i) => i.tipo === TIPO_GIACENZA && chiaveWallet(i.custodia) === chiaveWallet(d.custodia));
    if (esistente && !modalita) return { esistente };
    const somma = esistente && modalita === 'somma';
    const costoEur = (d.costoEur || 0) + (somma ? esistente.costoEur : 0);
    const nuovo = {
      id: esistente?.id ?? nuovoId('IN-MAN'),
      tipo: TIPO_GIACENZA,
      data: somma && esistente.data > d.data ? esistente.data : d.data,
      satoshi: d.satoshi + (somma ? esistente.satoshi : 0),
      costoEur,
      ...(costoEur === 0 ? { costoNonDocumentato: true } : {}),
      ...campiOpzionali(d, ['custodia', 'note']),
      fonte: 'manuale',
      creatoIl: esistente?.creatoIl ?? new Date().toISOString(),
    };
    mov.ingressi = esistente ? mov.ingressi.map((i) => (i.id === esistente.id ? nuovo : i)) : [...mov.ingressi, nuovo];
    await writeJson(FILE, mov);
    const avvisi = await avvisiAnno(nuovo.data);
    if (costoEur === 0) avvisi.push('Costo non documentato: vendendo questi BTC la plusvalenza risulta pari all\'intero ricavo.');
    return { movimento: nuovo, avvisi };
  });
}

// Data della giacenza dichiarata più recente: le transazioni importate fino a quel giorno
// potrebbero essere già comprese nella giacenza.
export async function dataUltimaGiacenza() {
  const { ingressi } = await leggiMovimenti();
  return ingressi.filter((i) => i.tipo === TIPO_GIACENZA).map((i) => i.data).sort().pop() ?? null;
}

export function validaUscita(d) {
  validaComune(d, TIPI_USCITA);
  if (d.tipo === 'trasferimento') {
    if (d.ricavoEur != null && d.ricavoEur !== 0) errore('Un trasferimento non ha ricavo (ricavoEur = 0)');
  } else if (!(typeof d.ricavoEur === 'number' && d.ricavoEur > 0)) {
    errore('Ricavo EUR: numero > 0 per vendita/spesa');
  }
  if (d.feeSatoshi != null && !(Number.isInteger(d.feeSatoshi) && d.feeSatoshi >= 0)) errore('Fee: intero >= 0');
  if (d.cambioEurBtc != null && !(typeof d.cambioEurBtc === 'number' && d.cambioEurBtc > 0)) errore('Cambio: numero > 0');
  const fonte = d.fonte ?? 'manuale';
  if (!FONTI_USCITA.includes(fonte)) errore(`Fonte non valida: ${fonte}`);
  return fonte;
}

export function aggiungiUscita(d) {
  return inSerieMovimenti(async () => {
    const fonte = validaUscita(d);
    const uscita = {
      id: nuovoId('OUT'),
      tipo: d.tipo,
      data: d.data,
      satoshi: d.satoshi,
      ricavoEur: d.tipo === 'trasferimento' ? 0 : d.ricavoEur,
      ...campiOpzionali(d, ['feeSatoshi', 'cambioEurBtc', 'fonteCambio', 'custodia', 'exchange', 'txid', 'indirizzo', 'note']),
      ...campiImport(d),
      fonte,
      creatoIl: new Date().toISOString(),
    };
    const mov = await leggiMovimenti();
    mov.uscite.push(uscita);
    await writeJson(FILE, mov);
    return { movimento: uscita, avvisi: await avvisiAnno(uscita.data) };
  });
}

function elimina(lista, id) {
  return inSerieMovimenti(async () => {
    const mov = await leggiMovimenti();
    const trovato = mov[lista].find((m) => m.id === id);
    if (!trovato) errore(`Movimento non trovato: ${id}`);
    mov[lista] = mov[lista].filter((m) => m.id !== id);
    await writeJson(FILE, mov);
    return { avvisi: await avvisiAnno(trovato.data) };
  });
}

export const eliminaIngresso = (id) => elimina('ingressi', id);
export const eliminaUscita = (id) => elimina('uscite', id);

// Prezzo EUR/BTC al 31/12, base dell'IVCA sui lotti ancora detenuti (inserito dall'utente, §4d).
export function impostaValoreMercato(anno, prezzo, fonte) {
  return inSerieMovimenti(async () => {
    if (!Number.isInteger(anno) || anno < 2000 || anno > 2100) errore('Anno non valido');
    if (!(typeof prezzo === 'number' && Number.isFinite(prezzo) && prezzo > 0)) errore('Valore EUR/BTC: numero > 0');
    const mov = await leggiMovimenti();
    mov.valoriMercato[anno] = prezzo;
    mov.fontiValoreMercato[anno] = fonte ? { fonte: String(fonte) } : { manuale: true };
    await writeJson(FILE, mov);
    return mov.valoriMercato;
  });
}

// Exchange dove si effettua la maggior parte delle operazioni (criterio della circolare 30/E per il cambio al 31/12):
// conta i movimenti (acquisti, vendite, ricevuti), non i BTC. I trasferimenti tra wallet propri non sono operazioni.
// Parità: vince l'exchange con l'operazione più recente. Nessun exchange noto: null.
export function exchangePrevalente({ ingressi = [], uscite = [] }) {
  const conta = new Map();
  for (const m of [...ingressi, ...uscite.filter((u) => u.tipo !== 'trasferimento')]) {
    if (!m.exchange) continue;
    const c = conta.get(m.exchange) ?? { n: 0, ultima: '' };
    conta.set(m.exchange, { n: c.n + 1, ultima: m.data > c.ultima ? m.data : c.ultima });
  }
  return [...conta].sort(([, a], [, b]) => b.n - a.n || b.ultima.localeCompare(a.ultima))[0]?.[0] ?? null;
}

// Exchange da usare per il cambio al 31/12: scelta dell'utente, altrimenti il prevalente, altrimenti Binance
// (predefinito dei movimenti già in archivio, senza exchange registrato).
export const exchangeEffettivo = (mov) => mov.exchangeRiferimento ?? exchangePrevalente(mov) ?? 'binance';

export function impostaExchangeRiferimento(exchange) {
  return inSerieMovimenti(async () => {
    if (exchange != null && !EXCHANGE_NOTI.includes(exchange)) errore(`Exchange non valido: ${exchange}`);
    const mov = await leggiMovimenti();
    mov.exchangeRiferimento = exchange ?? null;
    await writeJson(FILE, mov);
    return mov.exchangeRiferimento;
  });
}

// Prezzo di chiusura BTC/EUR di un giorno (candela giornaliera UTC) sull'exchange di riferimento; il 31/12 di un anno
// precompila il valore del Quadro RW. Il prezzo è una stima: l'utente lo conferma o lo corregge a mano.
// Exchange senza API storica pubblica (es. onetrading): errore, il prezzo si inserisce dal sito dell'exchange.
const GIORNO = 86400000;

const FONTI = {
  binance: {
    nome: 'Binance',
    url: (t) => `https://api.binance.com/api/v3/klines?symbol=BTCEUR&interval=1d&startTime=${t}&limit=1`,
    chiusura: (corpo, t) => { const c = corpo?.[0]; return c && c[0] === t ? Number(c[4]) : NaN; },
    urlMinuto: (t) => `https://api.binance.com/api/v3/klines?symbol=BTCEUR&interval=1m&startTime=${t}&limit=1`,
  },
  kraken: {
    nome: 'Kraken',
    url: (t) => `https://api.kraken.com/0/public/OHLC?pair=XBTEUR&interval=1440&since=${Math.floor(t / 1000) - 1}`,
    chiusura: (corpo, t) => Number(Object.values(corpo?.result ?? {}).find(Array.isArray)?.find((c) => c[0] === t / 1000)?.[4]),
    urlMinuto: (t) => `https://api.kraken.com/0/public/OHLC?pair=XBTEUR&interval=1&since=${Math.floor(t / 1000) - 1}`, // solo le ultime 720 candele
  },
  coinbase: {
    nome: 'Coinbase',
    url: (t) => { const d = new Date(t).toISOString(); return `https://api.exchange.coinbase.com/products/BTC-EUR/candles?granularity=86400&start=${d}&end=${d}`; },
    chiusura: (corpo, t) => Number(Array.isArray(corpo) ? corpo.find((c) => c[0] === t / 1000)?.[4] : NaN), // [time, low, high, open, close, volume]
    urlMinuto: (t) => { const d = new Date(t).toISOString(); return `https://api.exchange.coinbase.com/products/BTC-EUR/candles?granularity=60&start=${d}&end=${d}`; },
  },
};

export const exchangeSupportati = () => Object.keys(FONTI);

// Chiusura UTC di un giorno qualsiasi (AAAA-MM-GG). Le risposte buone si ricordano per tutta la vita del processo
// (una candela chiusa non cambia); con un `fetchFn` iniettato, come nei test, non si usa la cache.
const cachePrezzi = new Map();

export async function prezzoChiusuraGiorno(data, exchange = 'binance', fetchFn = fetch) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(data ?? '') || new Date(data).toISOString().slice(0, 10) !== data || data < '2010-01-01') throw new Error('Data non valida');
  const fonte = FONTI[exchange];
  if (!fonte) throw new Error(`Prezzo automatico non disponibile per «${exchange}»: inseriscilo dal sito dell'exchange`);
  const dataIt = data.split('-').reverse().join('/');
  const inizio = Date.parse(data);
  if (Date.now() < inizio + GIORNO) throw new Error(`Il prezzo al ${dataIt} non esiste ancora`);
  const chiave = `${exchange}|${data}`;
  const usaCache = fetchFn === fetch;
  if (usaCache && cachePrezzi.has(chiave)) return cachePrezzi.get(chiave);
  const r = await fetchFn(fonte.url(inizio));
  if (!r.ok) throw new Error(`${fonte.nome} non raggiungibile (${r.status})`);
  const chiusura = fonte.chiusura(await r.json(), inizio);
  if (!(chiusura > 0)) throw new Error(`Prezzo al ${dataIt} non disponibile su ${fonte.nome}`);
  const esito = { prezzoEurBtc: chiusura, fonte: `${fonte.nome}, chiusura UTC ${dataIt}` };
  if (usaCache) cachePrezzi.set(chiave, esito);
  return esito;
}

// Prezzo al minuto di un istante (ISO): chiusura della candela da 1 minuto che lo contiene, stessa struttura di risposta
// della candela giornaliera. Se l'exchange non ha quel minuto (storico corto, API senza dato) ripiega sulla chiusura del giorno.
export async function prezzoAlMomento(istante, exchange = 'binance', fetchFn = fetch) {
  const ms = Date.parse(istante);
  if (!Number.isFinite(ms)) throw new Error('Istante non valido');
  const giorno = new Date(ms).toISOString().slice(0, 10);
  const fonte = FONTI[exchange];
  if (!fonte) return prezzoChiusuraGiorno(giorno, exchange, fetchFn);
  const minuto = Math.floor(ms / 60000) * 60000;
  try {
    const r = await fetchFn(fonte.urlMinuto(minuto));
    if (r.ok) {
      const chiusura = fonte.chiusura(await r.json(), minuto);
      if (chiusura > 0) return { prezzoEurBtc: chiusura, fonte: `${fonte.nome}, ${new Date(minuto).toISOString().slice(0, 16).replace('T', ' ')} UTC` };
    }
  } catch { /* ripiego sul giorno */ }
  return prezzoChiusuraGiorno(giorno, exchange, fetchFn);
}

export function prezzoChiusura3112(anno, exchange = 'binance', fetchFn = fetch) {
  if (!Number.isInteger(anno) || anno < 2017) return Promise.reject(new Error('Anno non valido'));
  return prezzoChiusuraGiorno(`${anno}-12-31`, exchange, fetchFn);
}

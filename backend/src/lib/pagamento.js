import { normalizzaIban } from './iban.js';

// Blocco `pagamento` congelato nella fattura alla generazione (DatiPagamento XML + riquadro PDF).
// BTC non ha un codice ModalitaPagamento FatturaPA: per quella modalità l'XML non scrive
// DatiPagamento e vale la Causale BTC; l'indirizzo compare solo nel PDF.
export function costruisciPagamento(config, cliente) {
  const f = config.fatturazione;
  const modalita = cliente.modalitaPagamento || f.modalitaDefault;
  const usaBtc = modalita === 'BTC' || cliente.pagamentoBtc;
  const btcAddress = usaBtc ? (config.walletBtc?.[0]?.indirizzo ?? '') : '';
  if (!f.iban && !btcAddress) return null;
  return {
    modalita,
    iban: normalizzaIban(f.iban),
    intestatario: f.intestatario,
    istitutoFinanziario: f.istitutoFinanziario,
    giorniScadenza: Number.isFinite(cliente.giorniScadenza) ? cliente.giorniScadenza : f.giorniScadenzaDefault,
    btcAddress,
  };
}

const DATA_ISO = /^\d{4}-\d{2}-\d{2}$/;
export const MAX_RATE = 12;
const dataValida = (s) => DATA_ISO.test(s) && !Number.isNaN(Date.parse(`${s}T00:00:00Z`)) && new Date(`${s}T00:00:00Z`).toISOString().slice(0, 10) === s;

// Pagamento in più rate (FatturaPA TP01, un DettaglioPagamento per rata), congelato alla generazione.
// Vuoto o assente: null, pagamento unico. Lancia un Error con messaggio per l'utente se le rate non tornano.
export function normalizzaRate(rate, totale, dataFattura) {
  if (rate == null || (Array.isArray(rate) && rate.length === 0)) return null;
  if (!Array.isArray(rate) || rate.length < 2 || rate.length > MAX_RATE) throw new Error(`Le rate vanno da 2 a ${MAX_RATE}`);
  const normali = rate.map((r) => ({ scadenza: String(r?.scadenza ?? ''), importo: Number(Number(r?.importo).toFixed(2)) }));
  for (const r of normali) {
    if (!dataValida(r.scadenza)) throw new Error('Ogni rata deve avere una data di scadenza');
    if (dataFattura && r.scadenza < dataFattura) throw new Error('Una rata scade prima della data della fattura');
    if (!Number.isFinite(r.importo) || r.importo <= 0) throw new Error('Ogni rata deve avere un importo maggiore di zero');
  }
  normali.sort((a, b) => a.scadenza.localeCompare(b.scadenza));
  if (normali.some((r, i) => i > 0 && r.scadenza === normali[i - 1].scadenza)) throw new Error('Due rate hanno la stessa scadenza');
  const somma = normali.reduce((t, r) => t + Math.round(r.importo * 100), 0);
  if (somma !== Math.round(Number(totale) * 100)) {
    throw new Error(`La somma delle rate (${(somma / 100).toFixed(2)}) deve essere uguale al netto da pagare (${Number(totale).toFixed(2)})`);
  }
  return normali;
}

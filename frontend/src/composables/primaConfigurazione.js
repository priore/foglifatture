// Regole della prima configurazione guidata, senza Vue: quando si propone e cosa si controlla in ogni passo.
// Si propone solo a chi non ha ancora né dati del fornitore, né un cliente, né una fattura: chi ha già configurato non la vede mai.
import { pivaValida, codiceFiscaleValido, codiceSdiValido } from './useValidazioneFiscale.js';

export const primaConfigurazioneDovuta = ({ config, passi = [] }) =>
  !config?.primaConfigurazioneChiusa && !passi.some((p) => ['dati', 'cliente', 'fattura'].includes(p.id) && p.fatto);

// Archivio che ha già dati (altro dispositivo, sincronizzazione, clienti disattivati): non si scrive sopra e non si propone la guida.
export const archivioGiaPieno = (config) =>
  Boolean(config?.fornitore?.denominazione?.trim()) || (config?.clienti ?? []).some((c) => c.denominazione?.trim());

export const leggiTariffa = (testo) => Number(String(testo ?? '').trim().replace(',', '.'));

// Ritorna un messaggio per campo; oggetto vuoto = tutto a posto. La tariffa serve solo a chi registra le ore.
export function erroriCliente({ nome, gestione, tariffa }) {
  const errori = {};
  if (!String(nome ?? '').trim()) errori.nome = 'Campo obbligatorio: Nome del cliente';
  if (gestione === 'timesheet') {
    const t = leggiTariffa(tariffa);
    if (!Number.isFinite(t) || t <= 0) errori.tariffa = 'La tariffa oraria deve essere maggiore di zero';
  }
  return errori;
}

export function erroriDati({ nome, partitaIva }) {
  const errori = {};
  if (!String(nome ?? '').trim()) errori.nome = 'Campo obbligatorio: Nome o ragione sociale';
  const piva = String(partitaIva ?? '').trim();
  if (!piva) errori.partitaIva = 'Campo obbligatorio: Partita IVA';
  else if (!pivaValida(piva)) errori.partitaIva = 'La partita IVA ha undici cifre';
  return errori;
}

// Formati dei campi del popup «Completa i dati»; ciò che non è qui basta che non sia vuoto. Stessi vincoli del controllo FatturaPA.
const FORMATI = {
  partitaIva: [pivaValida, 'La partita IVA ha undici cifre'],
  codiceFiscale: [codiceFiscaleValido, 'Il codice fiscale ha sedici caratteri (undici cifre per una società)'],
  cap: [(v) => /^\d{5}$/.test(String(v).trim()), 'Il CAP ha cinque cifre'],
  provincia: [(v) => /^[A-Za-z]{2}$/.test(String(v).trim()), 'La provincia è la sigla di due lettere'],
  codiceDestinatarioSdi: [codiceSdiValido, 'Sette caratteri, oppure 0000000 se il cliente riceve via PEC'],
};

// `mancanti`: [{ sezione, campo, etichetta }]; `valori`: { 'sezione.campo': testo }. Ritorna { 'sezione.campo': messaggio }.
// `opzioni.clienteEstero`: l'identificativo fiscale di un cliente estero ha un altro formato (alfanumerico, fino a 28 caratteri).
export function erroriCampiMancanti(mancanti, valori, { clienteEstero = false } = {}) {
  const errori = {};
  for (const { sezione, campo, etichetta } of mancanti) {
    const chiave = `${sezione}.${campo}`;
    const v = String(valori[chiave] ?? '').trim();
    if (!v) { errori[chiave] = `Campo obbligatorio: ${etichetta}`; continue; }
    if (clienteEstero && sezione === 'cliente' && campo === 'partitaIva') {
      if (!/^[0-9A-Za-z]{1,28}$/.test(v)) errori[chiave] = 'Solo lettere e numeri, fino a 28 caratteri';
      continue;
    }
    const f = FORMATI[campo];
    if (f && !f[0](v)) errori[chiave] = f[1];
  }
  return errori;
}

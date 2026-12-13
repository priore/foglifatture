// Validazione conformità dati fattura contro le regole minime dello schema FatturaPA v1.2.2
// prima della generazione/invio XML, per evitare scarti SDI dovuti a dati malformati
// (es. campo troncato, CAP/P.IVA con lunghezza sbagliata) e restituire un errore specifico
// invece di far fallire in modo generico il parsing a valle.

import { ibanValido } from '../lib/iban.js';

const RE_PIVA = /^\d{11}$/;
const RE_CF = /^[0-9A-Za-z]{11,16}$/;
const RE_CAP = /^\d{5}$/;
const RE_PROVINCIA = /^[A-Za-z]{2}$/;
const RE_CODICE_DESTINATARIO = /^[0-9A-Za-z]{6,7}$/;
const RE_DATA = /^\d{4}-\d{2}-\d{2}$/;
// Identificativo fiscale estero: meno restrittivo (alfanumerico, 1-28 chars, spec FatturaPA)
const RE_ID_ESTERO = /^[0-9A-Za-z]{1,28}$/;

// Data odierna in Europe/Rome (formato AAAA-MM-GG, en-CA) per il confronto con la data fattura.
function oggiRoma(adesso = new Date()) {
  return adesso.toLocaleDateString('en-CA', { timeZone: 'Europe/Rome' });
}

export const ERRORE_CLIENTE_PA = 'Codice Destinatario di 6 caratteri: è un ufficio della Pubblica Amministrazione e il formato fattura PA non è supportato';

// 6 caratteri = codice ufficio della PA: richiede il formato FPA12, qui si produce solo FPR12.
export const eUfficioPA = (cliente) => (cliente?.paese ?? 'IT').toUpperCase() === 'IT'
  && String(cliente?.codiceDestinatarioSdi ?? '').trim().length === 6;

function requireCampo(errori, valore, etichetta) {
  if (valore == null || String(valore).trim() === '') errori.push(`${etichetta} mancante`);
}

function requireMatch(errori, valore, regex, etichetta) {
  if (valore != null && String(valore).trim() !== '' && !regex.test(String(valore).trim())) {
    errori.push(`${etichetta} non valido: "${valore}"`);
  }
}

/**
 * Verifica i dati di fornitore/cliente/fattura contro i vincoli minimi FatturaPA
 * prima di generare l'XML. Non sostituisce la validazione ufficiale SDI, ma intercetta
 * gli errori di formato più comuni (lunghezza P.IVA/CF/CAP, provincia, codice destinatario).
 * @returns {{ valido: boolean, errori: string[] }}
 */
export function validaDatiFatturaPA({ fornitore, cliente, fattura }, adesso = new Date()) {
  const errori = [];

  requireCampo(errori, fornitore?.denominazione, 'Denominazione fornitore');
  requireCampo(errori, fornitore?.partitaIva, 'Partita IVA fornitore');
  requireMatch(errori, fornitore?.partitaIva, RE_PIVA, 'Partita IVA fornitore (11 cifre)');
  requireCampo(errori, fornitore?.codiceFiscale, 'Codice Fiscale fornitore');
  requireMatch(errori, fornitore?.codiceFiscale, RE_CF, 'Codice Fiscale fornitore');
  requireCampo(errori, fornitore?.indirizzo, 'Indirizzo fornitore');
  requireMatch(errori, fornitore?.cap, RE_CAP, 'CAP fornitore (5 cifre)');
  requireCampo(errori, fornitore?.cap, 'CAP fornitore');
  requireCampo(errori, fornitore?.comune, 'Comune fornitore');
  requireMatch(errori, fornitore?.provincia, RE_PROVINCIA, 'Provincia fornitore (sigla 2 lettere)');
  requireCampo(errori, fornitore?.provincia, 'Provincia fornitore');

  const clienteEstero = (cliente?.paese ?? 'IT').toUpperCase() !== 'IT';
  requireCampo(errori, cliente?.denominazione, 'Denominazione cliente');
  requireCampo(errori, cliente?.partitaIva, 'Partita IVA / identificativo fiscale cliente');
  if (clienteEstero) {
    // Clienti esteri: identificativo meno restrittivo (VAT number estero, max 28 chars)
    requireMatch(errori, cliente?.partitaIva, RE_ID_ESTERO, 'Identificativo fiscale cliente estero (max 28 caratteri alfanumerici)');
  } else {
    requireMatch(errori, cliente?.partitaIva, RE_PIVA, 'Partita IVA cliente (11 cifre)');
  }
  requireCampo(errori, cliente?.indirizzo, 'Indirizzo cliente');
  if (!clienteEstero) {
    // Per clienti esteri CAP sarà "00000" e Provincia assente: non validare
    requireMatch(errori, cliente?.cap, RE_CAP, 'CAP cliente (5 cifre)');
    requireCampo(errori, cliente?.cap, 'CAP cliente');
    requireCampo(errori, cliente?.comune, 'Comune cliente');
    requireMatch(errori, cliente?.provincia, RE_PROVINCIA, 'Provincia cliente (sigla 2 lettere)');
    requireCampo(errori, cliente?.provincia, 'Provincia cliente');
    requireCampo(errori, cliente?.codiceDestinatarioSdi, 'Codice Destinatario SDI cliente');
    requireMatch(errori, cliente?.codiceDestinatarioSdi, RE_CODICE_DESTINATARIO, 'Codice Destinatario SDI cliente (6-7 caratteri)');
    if (eUfficioPA(cliente)) errori.push(ERRORE_CLIENTE_PA);
  } else {
    requireCampo(errori, cliente?.comune, 'Città/Comune cliente');
  }

  requireCampo(errori, fattura?.numero, 'Numero fattura');
  requireCampo(errori, fattura?.data, 'Data fattura');
  requireMatch(errori, fattura?.data, RE_DATA, 'Data fattura (formato AAAA-MM-GG)');
  if (RE_DATA.test(String(fattura?.data ?? '')) && fattura.data > oggiRoma(adesso)) {
    errori.push(`Data fattura nel futuro (${fattura.data}): lo SDI la scarta con errore 00403`);
  }
  if (fattura?.pagamento?.iban && ['MP05', 'MP19'].includes(fattura.pagamento.modalita) && !ibanValido(fattura.pagamento.iban)) {
    errori.push('IBAN in fattura non valido');
  }
  requireCampo(errori, fattura?.descrizione, 'Descrizione fattura');
  if (fattura?.imponibile == null || !Number.isFinite(Number(fattura.imponibile)) || Number(fattura.imponibile) <= 0) {
    errori.push('Imponibile fattura non valido');
  }

  return { valido: errori.length === 0, errori };
}

// Campi anagrafici che la fattura richiede e che sono ancora vuoti, in forma strutturata per il popup «Completa i dati».
// Solo ciò che si può compilare in anagrafica: numero, data, descrizione e importo vengono dalla fattura.
const CAMPI_FORNITORE = [
  ['denominazione', 'Nome o ragione sociale'], ['partitaIva', 'Partita IVA'], ['codiceFiscale', 'Codice fiscale'],
  ['indirizzo', 'Indirizzo'], ['cap', 'CAP'], ['comune', 'Comune'], ['provincia', 'Provincia'],
];
const CAMPI_CLIENTE_IT = [
  ['denominazione', 'Nome o ragione sociale'], ['partitaIva', 'Partita IVA'], ['indirizzo', 'Indirizzo'], ['cap', 'CAP'],
  ['comune', 'Comune'], ['provincia', 'Provincia'], ['codiceDestinatarioSdi', 'Codice destinatario SDI'],
];
// Cliente estero: CAP e provincia non si validano e il codice destinatario non serve.
const CAMPI_CLIENTE_ESTERO = [['denominazione', 'Nome o ragione sociale'], ['partitaIva', 'Identificativo fiscale'], ['indirizzo', 'Indirizzo'], ['comune', 'Città']];

/**
 * @returns {{ sezione: 'fornitore'|'cliente', campo: string, etichetta: string }[]}
 */
export function campiMancantiFatturaPA({ fornitore, cliente }) {
  const vuoto = (v) => v == null || String(v).trim() === '';
  const estero = (cliente?.paese ?? 'IT').toUpperCase() !== 'IT';
  return [
    ...CAMPI_FORNITORE.filter(([c]) => vuoto(fornitore?.[c])).map(([campo, etichetta]) => ({ sezione: 'fornitore', campo, etichetta })),
    ...(estero ? CAMPI_CLIENTE_ESTERO : CAMPI_CLIENTE_IT).filter(([c]) => vuoto(cliente?.[c])).map(([campo, etichetta]) => ({ sezione: 'cliente', campo, etichetta })),
  ];
}

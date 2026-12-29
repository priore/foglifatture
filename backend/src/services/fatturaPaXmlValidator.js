// Validazione conformità dati fattura contro le regole minime dello schema FatturaPA v1.2.2
// prima della generazione/invio XML, per evitare scarti SDI dovuti a dati malformati
// (es. campo troncato, CAP/P.IVA con lunghezza sbagliata) e restituire un errore specifico
// invece di far fallire in modo generico il parsing a valle.

import { ibanValido } from '../lib/iban.js';
import { testoXml } from '../lib/testoXml.js';
import { quantitaPrezzoXml } from './fatturaPaXmlGenerator.js';
import { paeseDi } from './clienteEsteroService.js';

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
export const eUfficioPA = (cliente) => paeseDi(cliente) === 'IT'
  && String(cliente?.codiceDestinatarioSdi ?? '').trim().length === 6;

function requireCampo(errori, valore, etichetta) {
  if (valore == null || String(valore).trim() === '') errori.push(`${etichetta} mancante`);
}

function requireMatch(errori, valore, regex, etichetta) {
  if (valore != null && String(valore).trim() !== '' && !regex.test(String(valore).trim())) {
    errori.push(`${etichetta} non valido: "${valore}"`);
  }
}

// Testo come finirà nell'XML: caratteri fuori da Basic Latin + Latin-1 e lunghezza massima dello schema.
function requireTesto(errori, valore, etichetta, rimedio, max) {
  const testo = testoXml(valore);
  const vietato = testo.match(/[^\t\n\r\x20-\xff]/u)?.[0];
  if (vietato) {
    const codice = vietato.codePointAt(0).toString(16).toUpperCase().padStart(4, '0');
    errori.push(`${etichetta}: il carattere «${vietato}» (U+${codice}) non è ammesso nella fattura elettronica. ${rimedio}`);
  }
  const lunghezza = testo.replace(/\r\n/g, '\n').length;
  if (max && lunghezza > max) errori.push(`${etichetta}: massimo ${max} caratteri, ora sono ${lunghezza}. ${rimedio}`);
}

function controllaTesti(errori, { fornitore, cliente, fattura }) {
  const anagrafica = 'Correggi il dato nelle Impostazioni';
  const rigenera = 'Correggi il dato e rigenera la fattura';
  for (const [chi, dati] of [['fornitore', fornitore], ['cliente', cliente]]) {
    requireTesto(errori, dati?.denominazione, `Denominazione ${chi}`, anagrafica, 80);
    requireTesto(errori, dati?.indirizzo, `Indirizzo ${chi}`, anagrafica, 60);
    requireTesto(errori, dati?.comune, `Comune ${chi}`, anagrafica, 60);
  }
  const civico = testoXml(fornitore?.numeroCivico).replace(/\r\n|[\t\r\n]/g, ' ');
  if (civico.trim() && (civico.length > 8 || /[^\x20-\x7e]/.test(civico))) {
    errori.push('Numero civico fornitore: massimo 8 caratteri senza accenti; sposta il resto in Indirizzo');
  }
  requireTesto(errori, fattura?.descrizione, 'Descrizione fattura', rigenera, 1000);
  // Le causali lunghe vengono divise dal generatore: qui solo i caratteri.
  if (fattura?.pagamentoBtc) requireTesto(errori, fattura.causaleBtc, 'Causale Bitcoin', 'Correggi la causale del cliente nelle Impostazioni e rigenera la fattura');
  for (const c of fattura?.trattamentoEstero?.causali ?? []) requireTesto(errori, c, 'Causale per cliente estero', rigenera);
  requireTesto(errori, fattura?.valutaFattura?.fonte, 'Fonte del cambio', rigenera);
  const p = fattura?.pagamento;
  if (p && p.modalita !== 'BTC') {
    requireTesto(errori, p.intestatario, 'Intestatario del conto', 'Correggi il dato nelle Impostazioni e rigenera la fattura', 200);
    if (['MP05', 'MP19'].includes(p.modalita)) {
      requireTesto(errori, p.istitutoFinanziario, 'Istituto finanziario', 'Correggi il dato nelle Impostazioni e rigenera la fattura', 80);
    }
  }
}

/**
 * Verifica i dati di fornitore/cliente/fattura contro i vincoli minimi FatturaPA
 * prima di generare l'XML. Non sostituisce la validazione ufficiale SDI, ma intercetta
 * gli errori di formato più comuni (lunghezza P.IVA/CF/CAP, provincia, codice destinatario).
 * @returns {{ valido: boolean, errori: string[] }}
 */
// `accettata`: documento già accettato dallo SDI (storico importato compreso), passato solo per il download: non si può
// rigenerare né correggere, quindi i controlli su testi, civico, 00423 e dati esteri non lo bloccano.
export function validaDatiFatturaPA({ fornitore, cliente, fattura, accettata = false }, adesso = new Date()) {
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

  // Accettata: i controlli di sempre restano quelli di sempre, anche sul paese vuoto (contava come estero).
  const clienteEstero = accettata ? (cliente?.paese ?? 'IT').toUpperCase() !== 'IT' : paeseDi(cliente) !== 'IT';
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
  // Il generatore somma imponibile e rivalsa: se non sono numeri non può produrre l'XML.
  if (typeof fattura?.imponibile !== 'number' || !Number.isFinite(fattura.imponibile) || fattura.imponibile <= 0
    || !Number.isFinite(fattura.rivalsaInps ?? 0) || typeof (fattura.rivalsaInps ?? 0) !== 'number') {
    errori.push('Imponibile fattura non valido');
  } else if (!accettata) {
    if (!(Number(fattura.oreTotali ?? 1) >= 0 && Number(fattura.tariffaOraria ?? fattura.imponibile) >= 0)) {
      errori.push('Ore o tariffa non valide (non numeriche o negative): rigenera la fattura');
    } else {
      const { quantita, prezzo } = quantitaPrezzoXml(fattura);
      // Tolleranza SDI: la differenza deve essere inferiore a 0,01.
      if (!(Math.abs(Number(quantita) * Number(prezzo) - Number(fattura.imponibile.toFixed(2))) < 0.01 - 1e-9)) {
        errori.push('Ore × tariffa non corrisponde all\'importo della fattura (SDI errore 00423): rigenera la fattura');
      }
    }
  }
  const numero = testoXml(fattura?.numero);
  if (numero.trim() && !accettata && !(/^[\x20-\x7e]{1,20}$/.test(numero) && /\d/.test(numero))) {
    errori.push(`Numero fattura «${fattura.numero}»: massimo 20 caratteri senza accenti e con almeno una cifra (SDI errore 00425)`);
  }
  // Senza il trattamento congelato un cliente estero uscirebbe con la Natura e le diciture di un italiano.
  if (clienteEstero && fattura && !fattura.trattamentoEstero && !fattura.importataDaStorico && !accettata) {
    // La nota di credito li ricalcola alla sua data: mancano solo se le regole di quell'anno non si leggono.
    errori.push(fattura.tipoDocumento === 'TD04'
      ? 'Nota di credito senza i dati per clienti esteri: controlla le regole fiscali dell\'anno della nota'
      : 'Fattura generata senza i dati per clienti esteri: rigenerala');
  }
  if (!accettata) controllaTesti(errori, { fornitore, cliente, fattura });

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
  const estero = paeseDi(cliente) !== 'IT';
  return [
    ...CAMPI_FORNITORE.filter(([c]) => vuoto(fornitore?.[c])).map(([campo, etichetta]) => ({ sezione: 'fornitore', campo, etichetta })),
    ...(estero ? CAMPI_CLIENTE_ESTERO : CAMPI_CLIENTE_IT).filter(([c]) => vuoto(cliente?.[c])).map(([campo, etichetta]) => ({ sezione: 'cliente', campo, etichetta })),
  ];
}

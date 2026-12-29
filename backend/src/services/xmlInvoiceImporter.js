// Importazione di una fattura elettronica storica da un file XML FatturaPA già emesso,
// per popolare l'archivio locale (invoices/) con lo storico pregresso.
import { XMLParser } from 'fast-xml-parser';
import { testoXml } from '../lib/testoXml.js';

// parseTagValue spento: numero fattura, progressivo, CAP e partita IVA sono testo (gli zeri contano);
// gli importi si convertono dove vengono letti.
const parser = new XMLParser({ removeNSPrefix: true, ignoreAttributes: true, parseTagValue: false });
const NOTE_DI_CREDITO = new Set(['TD04', 'TD08']);

// P.IVA senza prefisso IdPaese e con zeri iniziali reintegrati (11 cifre): alcuni XML storici
// la riportano con spazi o "IT" incollato, altri la perdono come numero (es. "8364111008").
export function normalizzaPiva(valore) {
  const pulita = String(valore || '').trim().toUpperCase().replace(/^IT/, '');
  return /^\d{1,11}$/.test(pulita) ? pulita.padStart(11, '0') : pulita;
}

// Gli import precedenti leggevano i testi di sole cifre come numeri («00007» salvato come «7»): se il valore
// salvato è quello del file senza zeri iniziali, vale quello del file. Altrimenti resta quello salvato.
function conZeriDelFile(salvato, delFile) {
  const s = String(salvato ?? '').trim();
  const f = String(delFile ?? '').trim();
  return /^0\d+$/.test(f) && /^\d+$/.test(s) && s === String(Number(f)) ? f : salvato;
}

// Reimport di un XML di un cliente già in elenco: ripristina gli zeri persi di CAP e partita IVA.
// Restituisce lo stesso oggetto se non c'è nulla da correggere o se l'XML è di un'altra partita IVA.
export function ripristinaZeriCliente(cliente, anagrafica) {
  if (!anagrafica || normalizzaPiva(cliente.partitaIva) !== normalizzaPiva(anagrafica.partitaIva)) return cliente;
  const cap = conZeriDelFile(cliente.cap, anagrafica.cap);
  const partitaIva = conZeriDelFile(cliente.partitaIva, anagrafica.partitaIva);
  return cap === cliente.cap && partitaIva === cliente.partitaIva ? cliente : { ...cliente, cap, partitaIva };
}

// Vera se il CedentePrestatore non è l'operatore: fattura ricevuta, non emessa. Senza la
// p.iva dell'operatore in config o senza p.iva nel cedente non si può decidere: false.
export function eFatturaRicevuta(contenutoXml, pivaOperatore) {
  const operatore = normalizzaPiva(pivaOperatore);
  const cedente = normalizzaPiva(parser.parse(contenutoXml).FatturaElettronica?.FatturaElettronicaHeader?.CedentePrestatore?.DatiAnagrafici?.IdFiscaleIVA?.IdCodice);
  return Boolean(operatore && cedente && operatore !== cedente);
}

// Gli import precedenti salvavano i numeri di sole cifre senza zeri iniziali («0012» come «12»).
export function stessoNumero(salvato, delFile) {
  const s = String(salvato).trim();
  return s === delFile || s === String(Number(delFile));
}

// Reimport sullo stesso mese e cliente: la fattura salvata non va sostituita, o si perderebbero i dati
// che esistono solo nell'app (incassi, nota di credito, scadenza, rivalsa, invii). Si aggiornano i campi
// letti dall'XML, e solo se è lo stesso documento (stesso numero).
export function unisciConEsistente(esistente, letta) {
  if (!esistente) return letta;
  if (!stessoNumero(esistente.numero, letta.numero)) {
    throw new Error(`Per questo mese e cliente esiste già la fattura n. ${esistente.numero}: l'XML (n. ${letta.numero}) non la sostituisce`);
  }
  const invii = esistente.invii?.length
    ? esistente.invii.map((i) => ({ ...i, progressivoInvio: conZeriDelFile(i.progressivoInvio, letta.invii?.[0]?.progressivoInvio) }))
    : letta.invii;
  const unita = { ...esistente, ...letta, invii };
  // L'XML porta ore e tariffa arrotondate: se è solo l'arrotondamento di quelle salvate, restano quelle.
  for (const k of ['oreTotali', 'tariffaOraria']) {
    if (esistente[k] != null && letta[k] != null && Math.abs(esistente[k] - letta[k]) <= 0.005 + 1e-9) unita[k] = esistente[k];
  }
  // Nell'XML la descrizione ha i caratteri tipografici sostituiti: resta quella scritta.
  if (esistente.descrizione && testoXml(esistente.descrizione).trim() === letta.descrizione) unita.descrizione = esistente.descrizione;
  // Fattura a importo manuale: l'XML la scrive come quantità 1 al prezzo dell'imponibile, che non sono ore.
  if (esistente.oreTotali == null && letta.oreTotali === 1 && letta.tariffaOraria === letta.imponibile) {
    unita.oreTotali = esistente.oreTotali;
    unita.tariffaOraria = esistente.tariffaOraria;
  }
  return unita;
}

// Estrae i soli campi rilevanti per il nostro modello Invoice; il resto dell'XML
// (dati fiscali di fornitore/cliente) resta nella config, non viene reimportato qui.
export function importaFatturaDaXml(contenutoXml) {
  const documento = parser.parse(contenutoXml);
  const fattura = documento.FatturaElettronica;
  if (!fattura) throw new Error('XML non riconosciuto: manca il nodo FatturaElettronica');

  const header = fattura.FatturaElettronicaHeader;
  const corpo = Array.isArray(fattura.FatturaElettronicaBody) ? fattura.FatturaElettronicaBody[0] : fattura.FatturaElettronicaBody;
  const datiGenerali = corpo.DatiGenerali.DatiGeneraliDocumento;
  const linee = [corpo.DatiBeniServizi.DettaglioLinee].flat();
  // Importata come fattura, una nota di credito diventerebbe un ricavo positivo.
  if (NOTE_DI_CREDITO.has(datiGenerali.TipoDocumento)) {
    throw Object.assign(new Error(`Nota di credito (${datiGenerali.TipoDocumento}): non importabile come fattura`), { codice: 'NOTA_CREDITO' });
  }

  const data = String(datiGenerali.Data); // formato ISO YYYY-MM-DD nel tracciato FatturaPA
  const [anno, mese] = data.split('-').map(Number);

  const bollo = datiGenerali.DatiBollo ? Number(datiGenerali.DatiBollo.ImportoBollo) : 0;

  // parseFloat tollera eventuali suffissi testuali residui (es. "60.00 (ORE)") in file storici.
  const numeroDa = valore => parseFloat(String(valore ?? '0').replace(',', '.')) || 0;

  // Il modello ha una sola riga: con più righe l'imponibile è la loro somma, senza ore e tariffa
  // (come le fatture a importo manuale: prezzi diversi non si possono mediare).
  // Accanto ad altre righe, quelle N1 (escluse ex art. 15: rimborsi anticipati, bollo riaddebitato)
  // non sono compensi; una fattura tutta N1 non viene azzerata.
  const nonN1 = linee.filter((l) => l.Natura !== 'N1');
  const compensi = nonN1.length ? nonN1 : linee;
  const imponibile = Number(compensi.reduce((tot, l) => tot + (Number(l.PrezzoTotale) || 0), 0).toFixed(2));
  const unaRiga = linee.length === 1;
  // Rivalsa INPS (cassa TC22): fuori dalle righe, quindi non si somma due volte all'imponibile.
  const rivalse = [datiGenerali.DatiCassaPrevidenziale ?? []].flat().filter((c) => c.TipoCassa === 'TC22');

  return {
    anno, mese,
    numero: String(datiGenerali.Numero),
    data,
    descrizione: linee.map((l) => String(l.Descrizione || '')).filter(Boolean).join('; '),
    oreTotali: unaRiga ? numeroDa(linee[0].Quantita) : null,
    tariffaOraria: unaRiga ? numeroDa(linee[0].PrezzoUnitario) : null,
    imponibile,
    ...(rivalse.length && { rivalsaInps: Number(rivalse.reduce((tot, c) => tot + numeroDa(c.ImportoContributoCassa), 0).toFixed(2)) }),
    bolloApplicabile: Boolean(datiGenerali.DatiBollo),
    bollo,
    nettoAPagare: Number(datiGenerali.ImportoTotaleDocumento) || 0,
    // Fattura storica: si assume già accettata da SDI (altrimenti non sarebbe nell'archivio
    // XML da cui si importa), quindi un solo tentativo di invio con esito "inviata".
    invii: [{
      // Alfanumerico libero (spec FatturaPA): preservato as-is, non convertito a Number
      // (i gestionali precedenti usano progressivi non numerici, es. "XEYon").
      progressivoInvio: String(header.DatiTrasmissione.ProgressivoInvio),
      dataInvio: data,
      esito: 'inviata',
      errore: null,
    }],
  };
}

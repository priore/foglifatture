import { test } from 'node:test';
import assert from 'node:assert/strict';
import { generaXmlFatturaPA, generaNomeFileXml } from './fatturaPaXmlGenerator.js';

const fornitore = {
  denominazione: 'Mario Rossi', partitaIva: '11111111111', codiceFiscale: 'RSSMRA80A01H501U',
  indirizzo: 'Via Esempio', numeroCivico: '12', cap: '00100', comune: 'Roma', provincia: 'RM',
};
const cliente = {
  denominazione: 'Azienda Cliente Srl', partitaIva: '22222222222', codiceDestinatarioSdi: '0000000',
  indirizzo: 'Via Cliente', cap: '20100', comune: 'Milano', provincia: 'MI',
};

test('include DatiBollo quando imponibile supera la soglia', () => {
  const xml = generaXmlFatturaPA({
    fornitore, cliente,
    fattura: { numero: '08/2026', data: '2026-08-31', descrizione: 'Servizi IT', oreTotali: 160, tariffaOraria: 11.25, imponibile: 1800, bollo: 2, bolloApplicabile: true, progressivoInvio: 8 },
  });
  assert.match(xml, /<DatiBollo>/);
  assert.match(xml, /<ImportoBollo>2\.00<\/ImportoBollo>/);
  assert.match(xml, /<RegimeFiscale>RF19<\/RegimeFiscale>/);
  assert.match(xml, /<Natura>N2\.2<\/Natura>/);
  assert.match(xml, /<ImportoTotaleDocumento>1800\.00<\/ImportoTotaleDocumento>/);
});

test('IdTrasmittente usa il codice fiscale, non la P.IVA (SDI errore 00300 su P.IVA nel campo)', () => {
  const xml = generaXmlFatturaPA({
    fornitore, cliente,
    fattura: { numero: '1', data: '2026-01-01', descrizione: 'x', oreTotali: 1, tariffaOraria: 1, imponibile: 1, bollo: 0, bolloApplicabile: false, progressivoInvio: 1 },
  });
  assert.match(xml, /<IdTrasmittente>\s*<IdPaese>IT<\/IdPaese>\s*<IdCodice>RSSMRA80A01H501U<\/IdCodice>\s*<\/IdTrasmittente>/);
});

test('omette DatiBollo quando non applicabile', () => {
  const xml = generaXmlFatturaPA({
    fornitore, cliente,
    fattura: { numero: '01/2026', data: '2026-01-15', descrizione: 'Servizi IT', oreTotali: 5, tariffaOraria: 10, imponibile: 50, bollo: 0, bolloApplicabile: false, progressivoInvio: 1 },
  });
  assert.doesNotMatch(xml, /<DatiBollo>/);
  assert.match(xml, /<ImportoTotaleDocumento>50\.00<\/ImportoTotaleDocumento>/);
});

test('escapa caratteri speciali XML nella denominazione', () => {
  const xml = generaXmlFatturaPA({
    fornitore: { ...fornitore, denominazione: 'A & B <Srl>' }, cliente,
    fattura: { numero: '1', data: '2026-01-01', descrizione: 'x', oreTotali: 1, tariffaOraria: 1, imponibile: 1, bollo: 0, bolloApplicabile: false, progressivoInvio: 1 },
  });
  assert.match(xml, /A &amp; B &lt;Srl&gt;/);
});

test('nome file conforme allo standard IT<P.IVA>_<PROGRESSIVO>.xml (progressivo alfanumerico libero)', () => {
  assert.equal(generaNomeFileXml(fornitore, 'a1b2c3d4e5'), 'IT11111111111_a1b2c3d4e5.xml');
});

test('fattura senza pagamentoBtc: XML identico, nessuna Causale BTC aggiunta (retro-compatibilità)', () => {
  const xml = generaXmlFatturaPA({
    fornitore, cliente,
    fattura: { numero: '1', data: '2026-01-01', descrizione: 'x', oreTotali: 1, tariffaOraria: 1, imponibile: 1, bollo: 0, bolloApplicabile: false, progressivoInvio: 1 },
  });
  assert.doesNotMatch(xml, /Bitcoin/);
});

test('fattura con pagamentoBtc congelato: aggiunge la Causale, escapata (letta da fattura, non da cliente)', () => {
  const xml = generaXmlFatturaPA({
    fornitore, cliente,
    fattura: {
      numero: '1', data: '2026-01-01', descrizione: 'x', oreTotali: 1, tariffaOraria: 1, imponibile: 1, bollo: 0, bolloApplicabile: false, progressivoInvio: 1,
      pagamentoBtc: true, causaleBtc: 'Pagamento ammesso in Bitcoin & simili',
    },
  });
  assert.match(xml, /<Causale>Pagamento ammesso in Bitcoin &amp; simili<\/Causale>/);
});

test('cliente con pagamentoBtc attivo ma fattura congelata senza: nessuna Causale (il flag cliente cambiato dopo non altera fatture già emesse)', () => {
  const xml = generaXmlFatturaPA({
    fornitore,
    cliente: { ...cliente, pagamentoBtc: true, causaleBtc: 'Pagamento ammesso in Bitcoin' },
    fattura: { numero: '1', data: '2026-01-01', descrizione: 'x', oreTotali: 1, tariffaOraria: 1, imponibile: 1, bollo: 0, bolloApplicabile: false, progressivoInvio: 1, pagamentoBtc: false },
  });
  assert.doesNotMatch(xml, /Bitcoin/);
});

const fatturaBase = { numero: '1', data: '2026-09-01', descrizione: 'x', oreTotali: 1, tariffaOraria: 100, imponibile: 100, bollo: 0, bolloApplicabile: false, progressivoInvio: 1 };
const pagamento = { modalita: 'MP05', iban: 'IT60X0542811101000000123456', intestatario: 'Mario Rossi', istitutoFinanziario: '', giorniScadenza: 30 };

test('DatiPagamento: bonifico con IBAN e scadenza = data + giorni', () => {
  const xml = generaXmlFatturaPA({ fornitore, cliente, fattura: { ...fatturaBase, pagamento } });
  assert.match(xml, /<CondizioniPagamento>TP02<\/CondizioniPagamento>/);
  assert.match(xml, /<ModalitaPagamento>MP05<\/ModalitaPagamento>/);
  assert.match(xml, /<DataScadenzaPagamento>2026-10-01<\/DataScadenzaPagamento>/);
  assert.match(xml, /<IBAN>IT60X0542811101000000123456<\/IBAN>/);
});

test('DatiPagamento: scadenza esplicita prevale, contanti senza IBAN', () => {
  const xml = generaXmlFatturaPA({ fornitore, cliente, fattura: { ...fatturaBase, dataScadenzaPagamento: '2026-09-15', pagamento: { ...pagamento, modalita: 'MP01' } } });
  assert.match(xml, /<DataScadenzaPagamento>2026-09-15<\/DataScadenzaPagamento>/);
  assert.doesNotMatch(xml, /<IBAN>/);
});

test('DatiPagamento unico: ImportoPagamento = imponibile + rivalsa INPS, come ImportoTotaleDocumento', () => {
  const xml = generaXmlFatturaPA({ fornitore, cliente, fattura: { ...fatturaBase, rivalsaInps: 4, pagamento } });
  assert.match(xml, /<ImportoTotaleDocumento>104.00<\/ImportoTotaleDocumento>/);
  assert.match(xml, /<ImportoPagamento>104.00<\/ImportoPagamento>/);
  const conNetto = generaXmlFatturaPA({ fornitore, cliente, fattura: { ...fatturaBase, rivalsaInps: 4, nettoAPagare: 104, bolloApplicabile: true, bollo: 2, pagamento } });
  assert.match(conNetto, /<ImportoPagamento>104.00<\/ImportoPagamento>/, 'il bollo non si somma');
});

test('valuta estera: Divisa resta EUR (importi in euro), corrispettivo in valuta e cambio in Causale', () => {
  const valutaFattura = { codice: 'USD', cambio: 1.1, fonte: 'Banca d\'Italia', dataQuotazione: '2026-08-31' };
  const xml = generaXmlFatturaPA({ fornitore, cliente, fattura: { ...fatturaBase, rivalsaInps: 4, valutaFattura } });
  assert.match(xml, /<Divisa>EUR<\/Divisa>/);
  assert.match(xml, /<ImportoTotaleDocumento>104.00<\/ImportoTotaleDocumento>/);
  assert.match(xml, /<Causale>Corrispettivo pari a 114\.40 USD al cambio 1\.1 USD\/EUR del 2026-08-31 \(fonte: Banca d&apos;Italia\)<\/Causale>/);
  const causale = xml.match(/<Causale>(Corrispettivo[^<]*)<\/Causale>/)[1];
  assert.ok(causale.length <= 200, 'Causale entro i 200 caratteri dello schema');
  assert.doesNotMatch(generaXmlFatturaPA({ fornitore, cliente, fattura: fatturaBase }), /Corrispettivo pari/);
  const strano = generaXmlFatturaPA({ fornitore, cliente, fattura: { ...fatturaBase, valutaFattura: { ...valutaFattura, cambio: 0.1 + 0.2 } } });
  assert.match(strano, /al cambio 0\.3 USD/, 'cambio senza code binarie');
});

test('DatiPagamento a rate: TP01, un DettaglioPagamento per rata con scadenza e importo propri', () => {
  const rate = [{ scadenza: '2026-10-31', importo: 60 }, { scadenza: '2026-11-30', importo: 40 }];
  const xml = generaXmlFatturaPA({ fornitore, cliente, fattura: { ...fatturaBase, dataScadenzaPagamento: '2026-09-15', pagamento, rate } });
  assert.match(xml, /<CondizioniPagamento>TP01<\/CondizioniPagamento>/);
  assert.equal(xml.match(/<DettaglioPagamento>/g).length, 2);
  assert.equal(xml.match(/<IBAN>IT60X0542811101000000123456<\/IBAN>/g).length, 2);
  assert.match(xml, /<DataScadenzaPagamento>2026-10-31<\/DataScadenzaPagamento>\s*<ImportoPagamento>60.00<\/ImportoPagamento>/);
  assert.match(xml, /<DataScadenzaPagamento>2026-11-30<\/DataScadenzaPagamento>\s*<ImportoPagamento>40.00<\/ImportoPagamento>/);
  assert.doesNotMatch(xml, /2026-09-15/);
});

test('senza blocco pagamento: nessun DatiPagamento (XML invariato)', () => {
  assert.doesNotMatch(generaXmlFatturaPA({ fornitore, cliente, fattura: fatturaBase }), /DatiPagamento/);
});

test('rivalsa INPS: DatiCassaPrevidenziale TC22 con importo 4%, totale documento = imponibile + rivalsa', () => {
  const xml = generaXmlFatturaPA({
    fornitore, cliente,
    fattura: { ...fatturaBase, rivalsaInps: 4 }, // 4% di 100
  });
  assert.match(xml, /<TipoCassa>TC22<\/TipoCassa>/);
  assert.match(xml, /<AlCassa>4\.00<\/AlCassa>/);
  assert.match(xml, /<ImportoContributoCassa>4\.00<\/ImportoContributoCassa>/);
  assert.match(xml, /<ImponibileCassa>100\.00<\/ImponibileCassa>/);
  assert.match(xml, /<ImportoTotaleDocumento>104\.00<\/ImportoTotaleDocumento>/);
});

test('senza rivalsa INPS: nessun DatiCassaPrevidenziale, totale = imponibile (retrocompatibilità)', () => {
  const xml = generaXmlFatturaPA({ fornitore, cliente, fattura: fatturaBase });
  assert.doesNotMatch(xml, /DatiCassaPrevidenziale/);
  assert.match(xml, /<ImportoTotaleDocumento>100\.00<\/ImportoTotaleDocumento>/);
});

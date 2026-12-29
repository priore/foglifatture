import { test } from 'node:test';
import assert from 'node:assert/strict';
import { validaDatiFatturaPA, campiMancantiFatturaPA } from './fatturaPaXmlValidator.js';

const fornitore = {
  denominazione: 'Mario Rossi', partitaIva: '11111111111', codiceFiscale: 'RSSMRA80A01H501U',
  indirizzo: 'Via Esempio', cap: '00100', comune: 'Roma', provincia: 'RM',
};
const cliente = {
  denominazione: 'Azienda Cliente Srl', partitaIva: '22222222222', codiceDestinatarioSdi: '0000000',
  indirizzo: 'Via Cliente', cap: '20100', comune: 'Milano', provincia: 'MI',
};
const fattura = {
  numero: '1', data: '2026-08-31', descrizione: 'Servizi IT', imponibile: 100, progressivoInvio: 1,
};

test('dati conformi: nessun errore', () => {
  const r = validaDatiFatturaPA({ fornitore, cliente, fattura });
  assert.equal(r.valido, true);
  assert.deepEqual(r.errori, []);
});

test('partita IVA troncata (bug reale: 165 invece di 00165) viene rilevata', () => {
  const r = validaDatiFatturaPA({ fornitore, cliente: { ...cliente, codiceDestinatarioSdi: '165' }, fattura });
  assert.equal(r.valido, false);
  assert.match(r.errori.join(';'), /Codice Destinatario SDI cliente/);
});

test('cliente PA (codice ufficio di 6 caratteri) fermato: il formato FPA12 non è supportato', () => {
  const r = validaDatiFatturaPA({ fornitore, cliente: { ...cliente, codiceDestinatarioSdi: 'UFABCD' }, fattura });
  assert.equal(r.valido, false);
  assert.match(r.errori.join(';'), /Pubblica Amministrazione/);
});

test('campi mancanti riportati singolarmente', () => {
  const r = validaDatiFatturaPA({ fornitore: { ...fornitore, cap: '' }, cliente, fattura: { ...fattura, numero: '' } });
  assert.equal(r.valido, false);
  assert.match(r.errori.join(';'), /CAP fornitore/);
  assert.match(r.errori.join(';'), /Numero fattura/);
});

test('data fattura nel futuro (fuso Europe/Rome) rifiutata, oggi e passato ok', () => {
  const adesso = new Date('2026-08-31T22:30:00Z'); // 1/9 00:30 a Roma
  const esito = (data) => validaDatiFatturaPA({ fornitore, cliente, fattura: { ...fattura, data } }, adesso);
  assert.equal(esito('2026-09-01').valido, true);
  assert.equal(esito('2026-08-31').valido, true);
  const futura = esito('2026-09-02');
  assert.equal(futura.valido, false);
  assert.match(futura.errori.join(';'), /00403/);
});

test('IBAN in fattura non valido rifiutato per bonifico, ignorato per contanti', () => {
  const pagamento = { modalita: 'MP05', iban: 'IT61X0542811101000000123456' };
  assert.match(validaDatiFatturaPA({ fornitore, cliente, fattura: { ...fattura, pagamento } }).errori.join(';'), /IBAN/);
  assert.equal(validaDatiFatturaPA({ fornitore, cliente, fattura: { ...fattura, pagamento: { ...pagamento, modalita: 'MP01' } } }).valido, true);
});

test('campiMancantiFatturaPA: anagrafica completa, nessun campo mancante', () => {
  assert.deepEqual(campiMancantiFatturaPA({ fornitore, cliente }), []);
});

test('campiMancantiFatturaPA: elenca sezione e campo, ignora spazi vuoti', () => {
  const r = campiMancantiFatturaPA({ fornitore: { ...fornitore, codiceFiscale: '', cap: '  ' }, cliente: { ...cliente, codiceDestinatarioSdi: null } });
  assert.deepEqual(r.map((m) => `${m.sezione}.${m.campo}`), ['fornitore.codiceFiscale', 'fornitore.cap', 'cliente.codiceDestinatarioSdi']);
});

test('campiMancantiFatturaPA: cliente estero non chiede CAP, provincia e codice destinatario', () => {
  const r = campiMancantiFatturaPA({ fornitore, cliente: { denominazione: 'Acme Ltd', partitaIva: 'GB123', indirizzo: '1 Road', comune: 'London', paese: 'GB' } });
  assert.deepEqual(r, []);
});

test('campiMancantiFatturaPA: anagrafica vuota (primo avvio) chiede tutto', () => {
  assert.equal(campiMancantiFatturaPA({ fornitore: {}, cliente: {} }).length, 14);
});

const errori = (altri) => validaDatiFatturaPA({ fornitore, cliente, fattura, ...altri }).errori.join(';');

test('numero civico: massimo 8 caratteri senza accenti, vuoto ammesso', () => {
  const messaggio = /Numero civico fornitore: massimo 8 caratteri senza accenti; sposta il resto in Indirizzo/;
  for (const numeroCivico of ['', '12/B', '12345678']) assert.equal(errori({ fornitore: { ...fornitore, numeroCivico } }), '');
  for (const numeroCivico of ['123456789', '12°', 'è']) assert.match(errori({ fornitore: { ...fornitore, numeroCivico } }), messaggio);
});

test('caratteri non ammessi e lunghezze: si controlla il testo come finirà nell’XML', () => {
  assert.equal(errori({ fattura: { ...fattura, descrizione: 'L’uso di 5 € – “ok”…\nfine' } }), '');
  assert.match(errori({ cliente: { ...cliente, denominazione: 'Škoda' } }), /Denominazione cliente: il carattere «Š» \(U\+0160\)/);
  assert.match(errori({ fattura: { ...fattura, pagamentoBtc: true, causaleBtc: 'x ₿' } }), /Causale Bitcoin: il carattere «₿»/);
  assert.equal(errori({ fattura: { ...fattura, pagamentoBtc: true, causaleBtc: 'x'.repeat(450) } }), '');
  assert.match(errori({ fattura: { ...fattura, descrizione: '€'.repeat(400) } }), /Descrizione fattura: massimo 1000 caratteri, ora sono 1200/);
  assert.match(errori({ fornitore: { ...fornitore, denominazione: 'x'.repeat(81) } }), /Denominazione fornitore: massimo 80/);
  assert.match(errori({ cliente: { ...cliente, indirizzo: 'x'.repeat(61) } }), /Indirizzo cliente: massimo 60/);
  const pagamento = { modalita: 'MP01', intestatario: 'x'.repeat(201) };
  assert.match(errori({ fattura: { ...fattura, pagamento } }), /Intestatario del conto: massimo 200/);
});

test('cliente estero senza trattamento congelato: errore, salvo storico e accettata', () => {
  const estero = { ...cliente, paese: 'DE' };
  const messaggio = /Fattura generata senza i dati per clienti esteri: rigenerala/;
  assert.match(errori({ cliente: estero }), messaggio);
  assert.equal(errori({ cliente: estero, accettata: true }), '');
  assert.match(errori({ cliente: estero, fattura: { ...fattura, tipoDocumento: 'TD04' } }), /Nota di credito senza i dati/);
  assert.equal(errori({ cliente: estero, accettata: true, fattura: { ...fattura, tipoDocumento: 'TD04' } }), '');
  for (const altro of [{ importataDaStorico: true }, { trattamentoEstero: { estero: true, natura: 'N2.1' } }]) {
    assert.equal(errori({ cliente: estero, fattura: { ...fattura, ...altro } }), '');
  }
});

test('quantità × prezzo fuori tolleranza anche con 8 decimali: bloccata', () => {
  assert.equal(errori({ fattura: { ...fattura, oreTotali: 2 + 1 / 3, tariffaOraria: 50, imponibile: 116.67 } }), '');
  assert.match(errori({ fattura: { ...fattura, oreTotali: 2, tariffaOraria: 40, imponibile: 100 } }), /00423/);
});

test('accettata (download): testi, civico e 00423 non bloccano; senza il flag sì, anche per lo storico importato', () => {
  const difetti = {
    fornitore: { ...fornitore, numeroCivico: '123456789' }, cliente: { ...cliente, denominazione: 'Škoda' },
    fattura: { ...fattura, oreTotali: 0, tariffaOraria: 100, importataDaStorico: true },
  };
  assert.equal(errori({ ...difetti, accettata: true }), '');
  for (const atteso of [/Numero civico/, /Denominazione cliente/, /00423/]) assert.match(errori(difetti), atteso);
});

test('00423: differenza di 0,01 esatta bloccata, inferiore ammessa', () => {
  const riga = (tariffaOraria) => errori({ fattura: { ...fattura, oreTotali: 1, tariffaOraria } });
  assert.match(riga(100.01), /00423/);
  assert.equal(riga(100.009), '');
});

test('numero documento: massimo 20 caratteri Basic Latin con almeno una cifra (00425)', () => {
  for (const numero of ['1', '2026/001 - A', 'x'.repeat(19) + '1']) assert.equal(errori({ fattura: { ...fattura, numero } }), '');
  for (const numero of ['ABC', 'x'.repeat(20) + '1', '1°']) {
    assert.match(errori({ fattura: { ...fattura, numero } }), /00425/);
    assert.equal(errori({ fattura: { ...fattura, numero }, accettata: true }), '');
  }
});

test('importi non numerici o negativi: errore, non eccezione', () => {
  for (const altro of [{ imponibile: '100' }, { imponibile: 'abc' }, { rivalsaInps: '4' }]) {
    assert.match(errori({ fattura: { ...fattura, ...altro } }), /Imponibile fattura non valido/);
  }
  for (const altro of [{ oreTotali: -2, tariffaOraria: -50 }, { oreTotali: 'due' }]) {
    assert.match(errori({ fattura: { ...fattura, ...altro } }), /Ore o tariffa non valide/);
  }
});

test('paese vuoto vale IT; tabulazione nel civico ammessa', () => {
  assert.equal(errori({ cliente: { ...cliente, paese: '' }, fornitore: { ...fornitore, numeroCivico: '12\tB' } }), '');
  assert.deepEqual(campiMancantiFatturaPA({ fornitore, cliente: { ...cliente, paese: '' } }), []);
});

test('accettata con paese vuoto: controlli come prima (cliente estero), nessun CAP o codice richiesto', () => {
  const vuoto = { denominazione: 'x', partitaIva: 'DE123', indirizzo: 'x', comune: 'x', paese: '' };
  assert.equal(errori({ cliente: vuoto, accettata: true }), '');
  assert.match(errori({ cliente: vuoto }), /CAP cliente/);
});

test('caratteri di controllo: C1 ammessi (XML 1.0 e XSD), C0 diversi da TAB, LF, CR segnalati', () => {
  const con = (c) => errori({ fattura: { ...fattura, descrizione: `a${c}b` } });
  for (const c of ['\t', '\n', '\r', '\u007f', '\u0080', '\u0085', '\u009f']) assert.equal(con(c), '');
  for (const c of ['\u0001', '\u001f']) assert.match(con(c), /Descrizione fattura: il carattere/);
});

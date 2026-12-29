import { test } from 'node:test';
import assert from 'node:assert/strict';
import { generaXmlFatturaPA, generaNomeFileXml, quantitaPrezzoXml } from './fatturaPaXmlGenerator.js';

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

const causali = (xml) => [...xml.matchAll(/<Causale>(.*?)<\/Causale>/g)].map((m) => m[1]);
const conData = (data) => generaXmlFatturaPA({
  fornitore, cliente,
  fattura: { numero: '1', data, descrizione: 'x', imponibile: 100, bollo: 0, bolloApplicabile: false, progressivoInvio: 1 },
});
const VECCHIE = [
  "Operazione senza applicazione dell'IVA ai sensi dell'art.1, comma 58, Legge 190/2014, regime forfetario.",
  "Operazione senza applicazione della ritenuta alla fonte a titolo di acconto ai sensi dell'art.1, comma 67, Legge 190/2014.",
];
const NUOVE = [
  "Operazione senza applicazione dell'IVA ai sensi dell'art. 234, comma 1, lett. a), D.Lgs. 19 giugno 2026, n. 117.",
  "Compenso non soggetto a ritenuta d'acconto ai sensi dell'art. 235, comma 4, D.Lgs. 19 giugno 2026, n. 117: il reddito cui le somme afferiscono risulta soggetto a imposta sostitutiva.",
];

test('diciture forfettarie scelte dalla data del documento: fino al 2026 L. 190/2014, dal 2027 D.Lgs. 117/2026', () => {
  assert.deepEqual(causali(conData('2026-12-31')), VECCHIE);
  assert.deepEqual(causali(conData('2027-01-01')), NUOVE);
  for (const data of [undefined, '', 'non-una-data']) assert.deepEqual(causali(conData(data)), VECCHIE);
  for (const c of NUOVE) assert.ok(c.length <= 200);
});

test('bollo: dicitura solo se dovuto, D.P.R. 642 fino al 2026 e solo DM 17/06/2014 dal 2027', () => {
  const conBollo = (data, bolloApplicabile) => generaXmlFatturaPA({
    fornitore, cliente,
    fattura: { ...fatturaBase, data, imponibile: 1000, bollo: bolloApplicabile ? 2 : 0, bolloApplicabile },
  });
  const attese = {
    '2026-12-31': "Imposta di bollo assolta in modo virtuale ai sensi dell'articolo 15 del d.p.r. 642/1972 e del DM 17/06/2014.",
    '2027-01-01': "Imposta di bollo assolta ai sensi dell'art. 6, comma 2, del DM 17 giugno 2014.",
  };
  for (const [data, attesa] of Object.entries(attese)) {
    const xml = conBollo(data, true);
    assert.deepEqual(causali(xml).filter((c) => c.startsWith('Imposta di bollo')), [attesa], data);
    assert.match(xml, /<BolloVirtuale>SI<\/BolloVirtuale>\s*<ImportoBollo>2\.00<\/ImportoBollo>/);
    assert.ok(causali(xml).every((c) => c.length <= 200), data);
    assert.doesNotMatch(conBollo(data, false), /Imposta di bollo|DatiBollo/, data);
  }
});

test('dal 2027 in N2.1 niente lett. a) (solo operazioni nazionali): parla la causale estera, mai una Causale vuota', () => {
  const estera = "Operazione non soggetta ad IVA ai sensi dell\'art. 17 del D.Lgs. 10/2026.";
  const di = (data, natura, causaliCliente) => causali(generaXmlFatturaPA({
    fornitore, cliente: { ...cliente, paese: 'DE' },
    fattura: { ...fatturaBase, data, trattamentoEstero: { estero: true, natura, causali: causaliCliente } },
  }));
  const xmlEstera = estera.replace("'", '&apos;');
  assert.deepEqual(di('2027-01-01', 'N2.1', [estera]), [NUOVE[1], xmlEstera]);
  for (const vuote of [null, [], [null], ['  ']]) {
    assert.deepEqual(di('2027-01-01', 'N2.1', vuote), ["Operazione non soggetta ad IVA per mancanza del requisito di territorialità.", NUOVE[1]]);
  }
  const ue = generaXmlFatturaPA({ fornitore, cliente: { ...cliente, paese: 'DE' }, fattura: { ...fatturaBase, data: '2027-01-01', trattamentoEstero: { estero: true, natura: 'N2.1', intrastat: true } } });
  assert.match(ue, /<Causale>Inversione contabile\. Operazione non soggetta ad IVA per mancanza/);
  assert.deepEqual(di('2027-01-01', 'N2.2', null), NUOVE);
  assert.deepEqual(di('2026-12-31', 'N2.1', [estera]), [...VECCHIE, xmlEstera]);
});

const tag = (xml, nome) => [...xml.matchAll(new RegExp(`<${nome}>([^<]*)</${nome}>`, 'g'))].map((m) => m[1]);
const genera = (fattura, altri = {}) => generaXmlFatturaPA({ fornitore, cliente, ...altri, fattura: { ...fatturaBase, ...fattura } });

test('riepilogo con rivalsa INPS: ImponibileImporto comprende la cassa (SDI 00422), anche sulla nota di credito', () => {
  for (const tipoDocumento of ['TD01', 'TD04']) {
    const xml = genera({ tipoDocumento, imponibile: 1000.1, rivalsaInps: 40, oreTotali: 1, tariffaOraria: 1000.1 });
    assert.deepEqual(tag(xml, 'ImponibileImporto'), ['1040.10']);
    assert.deepEqual(tag(xml, 'PrezzoTotale'), ['1000.10']);
    assert.deepEqual(tag(xml, 'Imposta'), ['0.00']);
  }
});

test('Quantita e PrezzoUnitario: solo i decimali che servono (SDI 00423)', () => {
  const xml = genera({ oreTotali: 160 + 20 / 60, tariffaOraria: 50, imponibile: 8016.67 });
  assert.deepEqual([...tag(xml, 'Quantita'), ...tag(xml, 'PrezzoUnitario')], ['160.3333', '50.00']);
  assert.deepEqual(tag(genera({ oreTotali: 3, tariffaOraria: 33.335, imponibile: 100.01 }), 'PrezzoUnitario'), ['33.335']);
  // Forza bruta su minuti, ore e tariffe: il controllo SDI passa sempre.
  for (const tariffa of [1, 11.25, 33.335, 50, 99.99, 250]) {
    for (let minuti = 1; minuti <= 250 * 60; minuti += 7) {
      const ore = minuti / 60;
      const imponibile = Number((ore * tariffa).toFixed(2));
      const { quantita, prezzo } = quantitaPrezzoXml({ oreTotali: ore, tariffaOraria: tariffa, imponibile });
      assert.ok(Math.abs(Number(quantita) * Number(prezzo) - imponibile) < 0.01, `${minuti} min a ${tariffa}`);
      assert.match(`${quantita} ${prezzo}`, /^\d+\.\d{2,8} \d+\.\d{2,8}$/);
    }
  }
});

test('NumeroCivico vuoto: elemento omesso', () => {
  for (const numeroCivico of ['', '  ', undefined]) {
    assert.doesNotMatch(genera({}, { fornitore: { ...fornitore, numeroCivico } }), /NumeroCivico/);
  }
});

test('testi: caratteri tipografici sostituiti solo nell’XML e causale lunga divisa', () => {
  const causaleBtc = 'parola '.repeat(64).trim();
  const fattura = { descrizione: 'L’attività “extra” – 5 €', pagamentoBtc: true, causaleBtc };
  const xml = genera(fattura);
  assert.deepEqual(tag(xml, 'Descrizione'), ['L&apos;attività &quot;extra&quot; - 5 EUR']);
  const btc = tag(xml, 'Causale').filter((c) => c.startsWith('parola'));
  assert.ok(btc.length === 3 && btc.every((c) => c.length <= 200));
  assert.equal(btc.join(' '), causaleBtc);
  assert.equal(fattura.descrizione, 'L’attività “extra” – 5 €');
});

test('codici anagrafici con spazi e minuscole: scritti come li vuole lo schema, dati salvati invariati', () => {
  const sporco = { ...fornitore, partitaIva: ' 11111111111 ', codiceFiscale: 'rssmra80a01h501u ', cap: '00100 ', provincia: ' rm', numeroCivico: '12\tB' };
  const xml = genera({}, { fornitore: sporco, cliente: { ...cliente, paese: '', cap: '20100 ', provincia: 'mi', partitaIva: '22222222222 ', codiceDestinatarioSdi: ' abcdefg' } });
  assert.deepEqual(tag(xml, 'CAP'), ['00100', '20100']);
  assert.deepEqual(tag(xml, 'Provincia'), ['RM', 'MI']);
  assert.deepEqual(tag(xml, 'IdCodice'), ['RSSMRA80A01H501U', '11111111111', '22222222222']);
  assert.deepEqual(tag(xml, 'CodiceFiscale'), ['RSSMRA80A01H501U', '22222222222']);
  assert.deepEqual([...tag(xml, 'CodiceDestinatario'), ...tag(xml, 'NumeroCivico'), ...tag(xml, 'Nazione')], ['ABCDEFG', '12 B', 'IT', 'IT']);
  assert.equal(sporco.provincia, ' rm');
});

test('causale della valuta: passa dalla divisione a 200 caratteri', () => {
  const xml = genera({ valutaFattura: { codice: 'USD', cambio: 1.1, fonte: 'fonte '.repeat(40).trim(), dataQuotazione: '2026-09-01' } });
  const lunghe = tag(xml, 'Causale').filter((c) => c.includes('fonte fonte'));
  assert.ok(lunghe.length === 2 && lunghe.every((c) => c.length <= 200));
});

test('10,125 €/h: la coppia a due decimali supera il controllo e resta quella di sempre', () => {
  const xml = genera({ oreTotali: 1, tariffaOraria: 10.125, imponibile: 10.13 });
  assert.deepEqual([...tag(xml, 'Quantita'), ...tag(xml, 'PrezzoUnitario')], ['1.00', '10.13']);
});

test('descrizione su più righe: a capo e tabulazione restano come scritti (lo schema li ammette)', () => {
  const descrizione = 'Riga uno\nRiga due\r\n\tterza & "ultima"';
  assert.match(genera({ descrizione }), /<Descrizione>Riga uno\nRiga due\r\n\tterza &amp; &quot;ultima&quot;<\/Descrizione>/);
});

test('bollo senza rivalsa: riepilogo uguale alle righe, il bollo non entra nei totali', () => {
  const xml = genera({ imponibile: 100, bollo: 2, bolloApplicabile: true });
  assert.deepEqual([tag(xml, 'ImportoBollo'), tag(xml, 'PrezzoTotale'), tag(xml, 'ImponibileImporto'), tag(xml, 'ImportoTotaleDocumento')],
    [['2.00'], ['100.00'], ['100.00'], ['100.00']]);
});

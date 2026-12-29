import { test } from 'node:test';
import assert from 'node:assert/strict';
import { importaFatturaDaXml, unisciConEsistente, ripristinaZeriCliente } from './xmlInvoiceImporter.js';

const riga = (descrizione, quantita, prezzo, totale) => `<DettaglioLinee><Descrizione>${descrizione}</Descrizione><Quantita>${quantita}</Quantita><PrezzoUnitario>${prezzo}</PrezzoUnitario><PrezzoTotale>${totale}</PrezzoTotale></DettaglioLinee>`;
const xml = (righe) => `<FatturaElettronica><FatturaElettronicaHeader><DatiTrasmissione><ProgressivoInvio>A1</ProgressivoInvio></DatiTrasmissione></FatturaElettronicaHeader><FatturaElettronicaBody><DatiGenerali><DatiGeneraliDocumento><Data>2026-01-10</Data><Numero>1</Numero><ImportoTotaleDocumento>150.00</ImportoTotaleDocumento></DatiGeneraliDocumento></DatiGenerali><DatiBeniServizi>${righe}</DatiBeniServizi></FatturaElettronicaBody></FatturaElettronica>`;

test('una riga: quantità, prezzo e imponibile restano quelli della riga', () => {
  const f = importaFatturaDaXml(xml(riga('Consulenza', '3.00', '50.00', '150.00')));
  assert.deepEqual([f.descrizione, f.oreTotali, f.tariffaOraria, f.imponibile], ['Consulenza', 3, 50, 150]);
});

test('più righe: imponibile uguale alla somma, sconto negativo compreso, senza errori di arrotondamento', () => {
  const f = importaFatturaDaXml(xml(riga('Analisi', '1.00', '100.10', '100.10') + riga('Sviluppo', '2.00', '30.10', '60.20') + riga('Sconto', '1.00', '-10.30', '-10.30')));
  assert.deepEqual([f.descrizione, f.oreTotali, f.tariffaOraria, f.imponibile], ['Analisi; Sviluppo; Sconto', null, null, 150]);
});

test('più righe: quelle escluse ex art. 15 (Natura N1) non entrano nell\'imponibile', () => {
  const rimborso = riga('Bollo', '1.00', '2.00', '2.00').replace('</DettaglioLinee>', '<Natura>N1</Natura></DettaglioLinee>');
  assert.equal(importaFatturaDaXml(xml(riga('Consulenza', '1.00', '150.00', '150.00') + rimborso)).imponibile, 150);
});

test('fattura con sole righe N1: l\'imponibile non viene azzerato', () => {
  const n1 = (totale) => riga('Rimborso', '1.00', totale, totale).replace('</DettaglioLinee>', '<Natura>N1</Natura></DettaglioLinee>');
  assert.equal(importaFatturaDaXml(xml(n1('150.00'))).imponibile, 150);
  assert.equal(importaFatturaDaXml(xml(n1('100.00') + n1('50.00'))).imponibile, 150);
});

test('reimport: aggiorna i dati letti dall\'XML e conserva quelli che esistono solo nell\'app', () => {
  const letta = importaFatturaDaXml(xml(riga('Analisi', '1.00', '100.00', '100.00') + riga('Sviluppo', '1.00', '50.00', '50.00')));
  const salvata = { numero: '1', imponibile: 100, oreTotali: 1, tariffaOraria: 100, rivalsaInps: 4, dataScadenzaPagamento: '2026-02-10', pagamenti: [{ data: '2026-02-01', importo: 150 }], notaCredito: { numero: '2' }, invii: [{ progressivoInvio: 'ZZ', esito: 'inviata' }] };
  const u = unisciConEsistente(salvata, letta);
  assert.deepEqual([u.imponibile, u.oreTotali, u.tariffaOraria], [150, null, null]);
  for (const k of ['rivalsaInps', 'dataScadenzaPagamento', 'pagamenti', 'notaCredito', 'invii']) assert.deepEqual(u[k], salvata[k], k);
});

test('reimport: senza fattura salvata o senza invii vale l\'XML; numero diverso rifiutato', () => {
  const letta = importaFatturaDaXml(xml(riga('Consulenza', '1.00', '150.00', '150.00')));
  assert.equal(unisciConEsistente(null, letta), letta);
  assert.deepEqual(unisciConEsistente({ numero: 1, invii: [] }, letta).invii, letta.invii);
  assert.throws(() => unisciConEsistente({ numero: '7' }, letta), /esiste già la fattura n\. 7/);
});

test('reimport di una fattura a importo manuale: restano senza ore', () => {
  const letta = importaFatturaDaXml(xml(riga('Forfait', '1.00', '150.00', '150.00')));
  const u = unisciConEsistente({ numero: '1', oreTotali: null, tariffaOraria: null }, letta);
  assert.deepEqual([u.oreTotali, u.tariffaOraria], [null, null]);
});

test('reimport: ore e tariffa con più di due decimali non vengono arrotondate; valori diversi sì aggiornati', () => {
  const letta = importaFatturaDaXml(xml(riga('Consulenza', '7.33', '45.55', '333.88')));
  const uguali = unisciConEsistente({ numero: '1', oreTotali: 7.333, tariffaOraria: 45.5512 }, letta);
  assert.deepEqual([uguali.oreTotali, uguali.tariffaOraria], [7.333, 45.5512]);
  const diverse = unisciConEsistente({ numero: '1', oreTotali: 8, tariffaOraria: 40 }, letta);
  assert.deepEqual([diverse.oreTotali, diverse.tariffaOraria], [7.33, 45.55]);
});

test('numero e progressivo restano come scritti, zeri compresi; gli importi sono numeri', () => {
  for (const numero of ['0012', '12.10', '1E5']) {
    const f = importaFatturaDaXml(xml(riga('Consulenza', '1.00', '150.00', '150.00')).replace('<Numero>1</Numero>', `<Numero>${numero}</Numero>`).replace('>A1<', '>00007<'));
    assert.deepEqual([f.numero, f.invii[0].progressivoInvio, f.imponibile, f.nettoAPagare], [numero, '00007', 150, 150]);
  }
});

test('reimport: un numero salvato senza zeri da un import precedente è lo stesso documento, non il contrario', () => {
  const letta = importaFatturaDaXml(xml(riga('Consulenza', '1.00', '150.00', '150.00')).replace('<Numero>1</Numero>', '<Numero>0012</Numero>'));
  assert.equal(unisciConEsistente({ numero: '12' }, letta).numero, '0012');
  assert.throws(() => unisciConEsistente({ numero: '00012' }, letta), /esiste già/);
  assert.throws(() => unisciConEsistente({ numero: '120' }, letta), /esiste già/);
});

test('reimport: il progressivo di invio salvato senza zeri torna quello del file, gli altri invii restano', () => {
  const letta = importaFatturaDaXml(xml(riga('Consulenza', '1.00', '150.00', '150.00')).replace('>A1<', '>00007<'));
  const invii = [{ progressivoInvio: '7', esito: 'inviata' }, { progressivoInvio: 'AB12C', esito: 'scartata' }, { progressivoInvio: '70' }];
  const u = unisciConEsistente({ numero: '1', invii }, letta);
  assert.deepEqual(u.invii.map((i) => i.progressivoInvio), ['00007', 'AB12C', '70']);
  assert.equal(u.invii[0].esito, 'inviata');
});

test('ripristinaZeriCliente: solo zeri persi di CAP e partita IVA, mai su un altro cliente', () => {
  const anagrafica = { partitaIva: '00123456789', cap: '00100' };
  const cliente = { id: 'a', partitaIva: '123456789', cap: '100', comune: 'Roma' };
  assert.deepEqual(ripristinaZeriCliente(cliente, anagrafica), { ...cliente, partitaIva: '00123456789', cap: '00100' });
  for (const invariato of [{ partitaIva: '00123456789', cap: '00100' }, { partitaIva: '00123456789', cap: '20100' }, { partitaIva: '00123456789', cap: '' }, { partitaIva: '99999999999', cap: '100' }]) {
    assert.equal(ripristinaZeriCliente(invariato, anagrafica), invariato);
  }
  assert.equal(ripristinaZeriCliente(cliente, null), cliente);
});

test('nota di credito (TD04, TD08): non importabile come fattura', () => {
  for (const tipo of ['TD04', 'TD08']) {
    const nc = xml(riga('Storno', '1.00', '150.00', '150.00')).replace('<Data>', `<TipoDocumento>${tipo}</TipoDocumento><Data>`);
    assert.throws(() => importaFatturaDaXml(nc), (e) => e.codice === 'NOTA_CREDITO' && e.message.includes(tipo));
  }
});

test('rivalsa INPS: letta dalla cassa TC22 (singola o elenco), senza cassa il campo non c’è', () => {
  const cassa = (tipo, importo) => `<DatiCassaPrevidenziale><TipoCassa>${tipo}</TipoCassa><ImportoContributoCassa>${importo}</ImportoContributoCassa></DatiCassaPrevidenziale>`;
  const con = (casse) => importaFatturaDaXml(xml(riga('x', '1.00', '100.00', '100.00')).replace('<Data>', `${casse}<Data>`));
  assert.deepEqual([con(cassa('TC22', '4.00')).rivalsaInps, con(cassa('TC22', '4.00')).imponibile], [4, 100]);
  assert.equal(con(cassa('TC01', '9.00') + cassa('TC22', '4.00')).rivalsaInps, 4);
  assert.equal('rivalsaInps' in con(''), false);
  assert.equal('rivalsaInps' in con(cassa('TC01', '9.00')), false);
});

test('reimport: ore a precisione piena e descrizione scritta restano', () => {
  const esistente = { numero: '1', oreTotali: 160 + 20 / 60, tariffaOraria: 33.335, imponibile: 5344.71, descrizione: 'L’attività – 5 €' };
  const letta = { numero: '1', oreTotali: 160.3333, tariffaOraria: 33.34, imponibile: 5344.71, descrizione: "L'attività - 5 EUR" };
  const unita = unisciConEsistente(esistente, letta);
  assert.deepEqual([unita.oreTotali, unita.tariffaOraria, unita.descrizione], [esistente.oreTotali, 33.335, esistente.descrizione]);
  assert.equal(unisciConEsistente(esistente, { ...letta, oreTotali: 161, descrizione: 'altro' }).oreTotali, 161);
});

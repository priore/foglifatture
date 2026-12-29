import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { fatturaDaNotaCredito } from './notaCreditoService.js';
import { generaXmlFatturaPA } from './fatturaPaXmlGenerator.js';

const regole = JSON.parse(readFileSync(new URL('../data/regole/2026.json', import.meta.url), 'utf8'));
const { diciture, tuIva } = regole.clientiEsteri;
const invoice = (dataNota) => ({
  numero: '9', data: '2026-12-15', imponibile: 100,
  trattamentoEstero: { estero: true, natura: 'N2.1', causali: [diciture.azAziendaUe], intrastat: true },
  notaCredito: { numero: '10', data: dataNota, descrizione: 'storno', imponibile: 100, rivalsaInps: 0 },
});

test('nota di credito: decide la sua data, non quella della fattura stornata', () => {
  const nuova = fatturaDaNotaCredito(invoice('2027-01-10'), regole);
  assert.deepEqual(nuova.trattamentoEstero.causali, [tuIva.diciture.azAziendaUe]);
  const xml = generaXmlFatturaPA({ fornitore: {}, cliente: { paese: 'DE' }, fattura: { ...nuova, progressivoInvio: 1 } });
  // N2.1: la lett. a) è solo nazionale, parla la causale estera.
  assert.doesNotMatch(xml, /art\. 234/);
  assert.doesNotMatch(xml, /190\/2014/);
  assert.deepEqual(fatturaDaNotaCredito(invoice('2026-12-31'), regole).trattamentoEstero.causali, [diciture.azAziendaUe]);
  assert.deepEqual(fatturaDaNotaCredito(invoice('2027-01-10'), null).trattamentoEstero.causali, [diciture.azAziendaUe]);
});

test('nota di credito: regole senza tuIva o incomplete e data non valida lasciano le diciture della fattura', () => {
  const originali = [diciture.azAziendaUe];
  const casi = [
    ['2027-01-10', { clientiEsteri: { diciture } }],
    ['2027-01-10', { clientiEsteri: { tuIva } }],
    ['2027-01-10', { clientiEsteri: { diciture, tuIva: { dal: tuIva.dal } } }],
    ['2027-01-10', { clientiEsteri: { diciture, tuIva: { dal: tuIva.dal, diciture: {} } } }],
    ['2027-01-10', { clientiEsteri: { diciture, tuIva: { ...tuIva, dal: undefined } } }],
    ['2027-01-10', { clientiEsteri: { diciture, tuIva: { ...tuIva, dal: '1/1/2027' } } }],
    ['non-una-data', regole],
    [undefined, regole],
  ];
  for (const [data, r] of casi) assert.deepEqual(fatturaDaNotaCredito(invoice(data), r).trattamentoEstero.causali, originali);
});

test('nota di credito di una fattura senza trattamento estero: si calcola dal cliente alla data della nota', () => {
  const { trattamentoEstero, ...senza } = invoice('2027-01-10');
  const t = fatturaDaNotaCredito(senza, regole, { paese: 'DE', tipo: 'azienda' }).trattamentoEstero;
  assert.deepEqual([t.natura, t.causali], ['N2.1', [tuIva.diciture.azAziendaUe]]);
  assert.equal(fatturaDaNotaCredito(senza, regole, { paese: 'IT' }).trattamentoEstero, null);
  assert.equal(fatturaDaNotaCredito(senza, null, { paese: 'DE' }).trattamentoEstero, null);
});

test('regole dell’anno inutilizzabili: nessuna eccezione, il trattamento resta vuoto (lo segnala il validatore)', () => {
  const { trattamentoEstero, ...senza } = invoice('2027-01-10');
  assert.equal(fatturaDaNotaCredito(senza, { clientiEsteri: { paesiUe: 5 } }, { paese: 'DE' }).trattamentoEstero, null);
});

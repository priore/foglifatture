// Flusso utente al cambio d'anno: archivio 2026, orologio a gennaio 2027, con le sole regole 2026.
// Numerazione che continua, fattura di dicembre emessa a gennaio, nota di credito, dashboard, scadenze, «Da fare».
// Le diciture per data sono già provate in fatturazione.test.js e nei test del generatore XML.
import { test, before, after, mock } from 'node:test';
import assert from 'node:assert/strict';
import { creaAmbiente } from './ambiente.js';
import { guardiaRete } from './guardie.js';
import { popolaModello, generaFattura, compilaTimesheet, simulaEsitoSdi, CLI } from './datiModello.js';
import { calcolaDaFare } from '../services/daFareService.js';

let amb, guardia, ultimo2026;
const api = async (metodo, percorso, corpo) => {
  const r = await amb.api(metodo, percorso, corpo);
  assert.equal(r.stato, 200, `${metodo} ${percorso}: ${r.testo.slice(0, 200)}`);
  return r;
};
const dashboard = async (query = '') => (await api('GET', `/api/forfettario/dashboard${query}`)).corpo;

before(async () => {
  mock.timers.enable({ apis: ['Date'], now: new Date('2026-12-30T10:00:00Z') });
  guardia = guardiaRete();
  amb = await creaAmbiente();
  await popolaModello(amb);
  await compilaTimesheet(amb, 2026, 12, CLI.it);
  // Il modello lascia il cliente UE senza identificativo: serve per scaricare l'XML.
  const config = (await api('GET', '/api/config')).corpo;
  config.clienti.find((c) => c.id === CLI.ue).partitaIva = 'DE123456789';
  await api('PUT', '/api/config', config);
  const dicembre = await generaFattura(amb, 2026, 11, CLI.ue, { importo: 1000, descrizione: 'x', data: '2026-12-29' });
  assert.equal(dicembre.stato, 200, dicembre.testo);
  ultimo2026 = Number(dicembre.corpo.numero);
  mock.timers.setTime(new Date('2027-01-05T10:00:00Z').getTime());
});
after(async () => { mock.timers.reset(); guardia.ripristina(); await amb.chiudi(); });

test('dashboard di gennaio senza anno: è il 2027, vuoto; il 2026 resta consultabile', async () => {
  const d = await dashboard();
  assert.deepEqual([d.anno, d.ricaviCumulati, d.cassa.ricaviCumulati], [2027, 0, 0]);
  assert.ok((await dashboard('?anno=2026')).ricaviCumulati > 0);
});

test('incasso di gennaio di una fattura 2026: per cassa è 2027, non 2026', async () => {
  const cassa = async (anno) => (await dashboard(`?anno=${anno}`)).cassa.ricaviCumulati;
  const prima = await cassa(2026);
  await api('POST', '/api/forfettario/pagamenti/conferma', { anno: 2026, mese: 11, clienteId: CLI.ue, dataPagamento: '2027-01-04', importo: 1000 });
  assert.deepEqual([await cassa(2026), await cassa(2027)], [prima, 1000]);
});

test('dicembre 2026 fatturato a gennaio e prima fattura 2027: la numerazione continua, non riparte da 1', async () => {
  const arretrata = await generaFattura(amb, 2026, 12, CLI.it, { data: '2027-01-04' });
  assert.equal(arretrata.stato, 200, arretrata.testo);
  assert.equal(Number(arretrata.corpo.numero), ultimo2026 + 1);
  assert.equal((await generaFattura(amb, 2027, 1, CLI.ue, { importo: 100, descrizione: 'x', data: '2027-01-05', numero: '1' })).stato, 409);
  const nuova = await generaFattura(amb, 2027, 1, CLI.ue, { importo: 100, descrizione: 'x', data: '2027-01-05' });
  assert.equal(nuova.stato, 200, nuova.testo);
  assert.equal(Number(nuova.corpo.numero), ultimo2026 + 2);
  // Senza regole 2027 la fattura estera usa quelle 2026, con le diciture del Testo unico IVA.
  assert.equal(nuova.corpo.trattamentoEstero.natura, 'N2.1');
  assert.match(nuova.corpo.trattamentoEstero.causali[0], /D\.Lgs\. 10\/2026/);
  const xml = (await api('GET', `/api/invoice/2027/1/${CLI.ue}/xml`)).testo;
  assert.match(xml, new RegExp(`<Data>2027-01-05</Data>\\s*<Numero>${ultimo2026 + 2}</Numero>`));
  const sequenza = (await api('GET', '/api/invoice/sequenza')).corpo;
  assert.equal(sequenza.ok, true);
  assert.equal((await dashboard('?anno=2027')).ricaviCumulati, 100, 'per competenza solo il mese 2027');
});

test('nota di credito 2027 su fattura 2026, senza data: prende quella di Roma e il numero successivo', async () => {
  const competenza = async (anno) => (await dashboard(`?anno=${anno}`)).ricaviCumulati;
  const [c26, c27] = [await competenza(2026), await competenza(2027)];
  await simulaEsitoSdi(amb, 2026, 11, CLI.ue, 'FFFFF', 'RC');
  // 23:30 UTC del 31 dicembre: in Italia è già il 1° gennaio.
  mock.timers.setTime(new Date('2026-12-31T23:30:00Z').getTime());
  const base = `/api/invoice/2026/11/${CLI.ue}/nota-credito`;
  const r = (await api('POST', base, { conferma: true, importo: 300 })).corpo;
  mock.timers.setTime(new Date('2027-01-05T10:00:00Z').getTime());
  assert.deepEqual([r.notaCredito.data, Number(r.notaCredito.numero)], ['2027-01-01', ultimo2026 + 3]);
  const xml = (await api('GET', `${base}/xml`)).testo;
  assert.match(xml, /<TipoDocumento>TD04<\/TipoDocumento>/);
  assert.match(xml, new RegExp(`<DatiFattureCollegate>\\s*<IdDocumento>${ultimo2026}</IdDocumento>\\s*<Data>2026-12-29</Data>`));
  assert.match(xml, /art\. 17 del D\.Lgs\. 10\/2026/);
  // Lo storno resta sulla fattura stornata: riduce il 2026 per competenza, non il 2027.
  assert.deepEqual([await competenza(2026), await competenza(2027)], [c26 - 300, c27]);
});

test('scadenze fiscali a gennaio: quelle del 2027, con le date spostate ai giorni lavorativi', async () => {
  const { scadenze } = (await api('GET', '/api/forfettario/scadenze-fiscali')).corpo;
  const di = (tipo) => scadenze.filter((s) => s.tipo === tipo).map((s) => s.data);
  assert.deepEqual(di('INPS gestione separata'), ['2027-06-30', '2027-11-30']);
  assert.deepEqual(di('Saldo + I acconto imposta sostitutiva'), ['2027-06-30']);
  assert.match(scadenze.find((s) => s.tipo === 'Saldo + I acconto imposta sostitutiva').descrizione, /^Saldo 2026 \+ I acconto 2027/);
  // Solo i trimestri del 2027: non si pretende qui l'assenza o la presenza del IV trimestre 2026.
  const intrastat = di('Intrastat servizi resi');
  for (const data of ['2027-04-26', '2027-07-26', '2027-10-25', '2028-01-25']) assert.ok(intrastat.includes(data), `manca ${data}`);
  assert.deepEqual(guardia.violazioni, []);
});

test('«Da fare» al cambio d\'anno: dicembre da fatturare, scadenze per data di Roma, F24 di gennaio visto da dicembre', () => {
  const dati = {
    mesiConOre: [{ anno: 2026, mese: 12, clienteId: 'a', ore: 8 }, { anno: 2027, mese: 1, clienteId: 'a', ore: 8 }],
    fatture: [{ anno: 2026, mese: 11, clienteId: 'a', numero: '9', nettoAPagare: 100, dataScadenzaPagamento: '2026-12-31', invii: [{ esito: 'inviata', esitoSdi: { stato: 'accettata' } }] }],
    f24: [{ id: 'f', tipo: 'F24', stato: 'da_pagare', dataPagamento: '2027-01-04' }],
  };
  const voci = (iso) => Object.fromEntries(calcolaDaFare({ ...dati, adesso: new Date(iso) }).gruppi.map((g) => [g.tipo, g.voci]));
  const prima = voci('2026-12-31T22:30:00Z'); // 23:30 a Roma
  assert.equal(prima['mesi-da-fatturare'], undefined);
  assert.equal(prima['fatture-scadute'], undefined);
  assert.equal(prima['f24-in-scadenza'][0].scaduto, false);
  const dopo = voci('2026-12-31T23:30:00Z'); // 00:30 del 1° gennaio a Roma
  assert.deepEqual(dopo['mesi-da-fatturare'].map((v) => [v.anno, v.mese]), [[2026, 12]]);
  assert.equal(dopo['fatture-scadute'].length, 1);
});

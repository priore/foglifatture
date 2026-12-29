// Flusso utente: bollo trimestrale segnato come pagato, visto a gennaio 2027 (IV trimestre 2026 ancora da versare),
// con le scadenze Intrastat del IV trimestre 2026.
import { test, before, after, mock } from 'node:test';
import assert from 'node:assert/strict';
import { creaAmbiente } from './ambiente.js';
import { popolaModello, generaFattura, CLI } from './datiModello.js';

const F = '/api/forfettario';
let amb, store, mcp, notifiche;
before(async () => {
  mock.timers.enable({ apis: ['Date'], now: new Date('2027-01-05T10:00:00Z') });
  amb = await creaAmbiente();
  store = await import('../lib/jsonStore.js');
  mcp = await import('../services/mcpService.js');
  notifiche = await import('../services/notificheFiscaliService.js');
  await popolaModello(amb);
  const r = await generaFattura(amb, 2026, 11, CLI.it, { importo: 1000, descrizione: 'Consulenza di novembre' });
  assert.equal(r.stato, 200, r.testo);
});
after(async () => { mock.timers.reset(); await amb.chiudi(); });

const bollo = async (anno) => (await amb.api('GET', `${F}/bollo/${anno}`)).corpo;
const pagato = (metodo, anno, trim, corpo) => amb.api(metodo, `${F}/bollo/${anno}/trim/${trim}/pagato`, corpo);
const pdf = async (anno, trim) => (await amb.api('GET', `${F}/bollo/${anno}/trim/${trim}/f24/pdf`)).stato;
const codici = (b) => b.scadenze.map((s) => [s.data, s.importo, s.righe.map((r) => `${r.codice}:${r.importo}`)]);
const conRete = (f) => f.filter((q) => q.importo > 0);

test('trimestri rinviati: una riga per trimestre col proprio codice sulla stessa scadenza', async () => {
  const b = await bollo(2026);
  const [q1, q2, q4] = conRete(b.trimestri);
  assert.deepEqual([q1.codice, q1.scadenzaTrimestre, q2.codice, q2.scadenzaTrimestre, q4.codice], ['2521', 3, '2522', 3, '2524']);
  assert.deepEqual(codici(b), [
    ['2026-11-30', q1.importo + q2.importo, [`2521:${q1.importo}`, `2522:${q2.importo}`]],
    ['2027-03-01', q4.importo, [`2524:${q4.importo}`]], // 28/2/2027 è domenica
  ]);
  assert.equal(await pdf(2026, 3), 200);
});

test('gennaio 2027: il IV trimestre 2026 è visibile anche guardando il 2027, con l\'Intrastat di gennaio', async () => {
  const b = await bollo(2027);
  assert.deepEqual(b.trimestri, []);
  assert.deepEqual(b.arretrati.map((q) => [q.anno, q.trimestre, q.data]), [[2026, 4, '2027-03-01']]);
  assert.equal('arretrati' in await bollo(2026), false);
  await store.writeJson('scadenzeFiscali.json', { anno: 2027, aggiornatoIl: new Date().toISOString(), proroghe: [], fonte: 'prova' });
  const { scadenze } = (await amb.api('GET', `${F}/scadenze-fiscali`)).corpo;
  const intrastat = scadenze.filter((s) => s.tipo === 'Intrastat servizi resi').map((s) => s.data);
  assert.deepEqual(intrastat, ['2027-01-25', '2027-04-26', '2027-07-26', '2027-10-25', '2028-01-25']);
});

test('segna e annulla: il trimestre pagato non è più dovuto; i versamenti F24 non cambiano', async () => {
  const prima = await bollo(2026);
  const [q1, q2] = prima.trimestri;
  const versamenti = await store.readJson('f24Versamenti.json');
  assert.equal(await store.readJson('bolloPagato.json'), null, 'il file nasce al primo uso');

  assert.equal((await pagato('POST', 2026, 1, { importo: q1.importo })).stato, 204);
  let b = await bollo(2026);
  assert.deepEqual(b.scadenze[0].righe.map((r) => r.codice), ['2522']);
  assert.equal(b.scadenze[0].totale, q2.importo);
  assert.deepEqual([b.trimestri[0].residuo, b.trimestri[0].pagato, b.trimestri[0].pagatoIl], [0, q1.importo, '2027-01-05']);
  const m = await mcp.callTool('bollo_trimestrale', { anno: 2026 });
  assert.equal(m.trimestri[0].importo, q2.importo);
  assert.deepEqual(m.pagati, [{ trim: 1, anno: 2026, importoPagato: q1.importo, segnatoIl: '2027-01-05', residuo: 0 }]);

  assert.equal((await pagato('POST', 2026, 2, { importo: q2.importo })).stato, 204);
  b = await bollo(2026);
  assert.deepEqual(b.scadenze.map((s) => s.trimestre), [4]);
  assert.equal(await pdf(2026, 3), 404);
  // Il promemoria della scadenza del 30/11 non parte più.
  const avvisi = (lista) => notifiche.calcolaNotifiche('2026-11-25', '2026-12-02', { f24List: [], scadenzeBollo: notifiche.appiattisciBollo([lista]), crediti: [], stato: {}, scadenzeIntrastat: [] });
  assert.equal(avvisi(prima).length, 1);
  assert.equal(avvisi(b).length, 0);
  assert.deepEqual(await store.readJson('f24Versamenti.json'), versamenti);

  assert.equal((await pagato('DELETE', 2026, 1)).stato, 204);
  assert.equal((await pagato('DELETE', 2026, 2)).stato, 204);
  assert.deepEqual(codici(await bollo(2026)), codici(prima));
});

test('nuova fattura dopo il pagamento: resta da versare solo la differenza', async () => {
  const q1 = (await bollo(2026)).trimestri[0];
  await pagato('POST', 2026, 1, { importo: q1.importo });
  const r = await generaFattura(amb, 2026, 2, CLI.rivalsa);
  assert.equal(r.stato, 200, r.testo);
  const b = await bollo(2026);
  assert.deepEqual([b.trimestri[0].importo, b.trimestri[0].pagato, b.trimestri[0].residuo], [q1.importo + 2, q1.importo, 2]);
  assert.equal(b.scadenze[0].righe[0].importo, 2);
  await pagato('POST', 2026, 1, { importo: q1.importo + 2 });
  assert.equal((await bollo(2026)).trimestri[0].residuo, 0);
  assert.equal((await store.readJson('bolloPagato.json')).length, 1);
  await pagato('DELETE', 2026, 1);
});

test('totale del trimestre sceso sotto il pagato: residuo zero, niente da versare, il pagato resta visibile', async () => {
  const [q1] = (await bollo(2026)).trimestri;
  const { writeJson, readJson } = await import('../lib/jsonStore.js');
  const prima = await readJson('bolloPagato.json', []);
  await writeJson('bolloPagato.json', [...prima, { anno: 2026, trimestre: 1, importo: q1.importo + 2, data: '2027-01-05' }]);
  try {
    const b = await bollo(2026);
    assert.deepEqual([b.trimestri[0].importo, b.trimestri[0].pagato, b.trimestri[0].residuo], [q1.importo, q1.importo + 2, 0]);
    assert.ok(!b.scadenze.some((s) => s.righe.some((r) => r.codice === q1.codice)));
  } finally {
    await writeJson('bolloPagato.json', prima);
  }
});

test('richieste non valide: rifiutate senza scrivere', async () => {
  const prima = await store.readJson('bolloPagato.json');
  for (const [anno, trim, corpo] of [[2026, 5, { importo: 2 }], ['abc', 1, { importo: 2 }], [2026, 3, { importo: 2 }], [2026, 1, { importo: 9999 }], [2026, 1, {}], [2026, 1, { importo: '2' }]]) {
    assert.equal((await pagato('POST', anno, trim, corpo)).stato, 400, JSON.stringify([anno, trim, corpo]));
  }
  assert.deepEqual(await store.readJson('bolloPagato.json'), prima);
});

test('dopo la scadenza del IV trimestre non resta nulla di arretrato nella pagina', async () => {
  mock.timers.setTime(new Date('2027-03-02T10:00:00Z').getTime());
  assert.deepEqual((await bollo(2027)).arretrati, []);
});

test('artigiani a gennaio e febbraio: compaiono IV rata e Intrastat dell\'anno prima finché non passano, senza doppioni', async () => {
  const config = (await amb.api('GET', '/api/config')).corpo;
  config.forfettario.gestionePrevidenziale = '';
  assert.equal((await amb.api('PUT', '/api/config', config)).stato, 200);
  const date = async (oggi) => {
    mock.timers.setTime(new Date(`${oggi}T10:00:00Z`).getTime());
    await store.writeJson('scadenzeFiscali.json', { anno: 2027, aggiornatoIl: new Date().toISOString(), proroghe: [], fonte: 'prova' });
    const { scadenze } = (await amb.api('GET', `${F}/scadenze-fiscali`)).corpo;
    const chiavi = scadenze.map((s) => `${s.data} ${s.tipo}`);
    assert.equal(new Set(chiavi).size, chiavi.length, 'doppioni');
    const vecchie = scadenze.filter((s) => /IV rata fissa 2026|IV trim\. 2026/.test(s.descrizione)).map((s) => s.data);
    const strumento = (await mcp.callTool('scadenze_fiscali', { anno: 2027 })).scadenze.filter((s) => s.data < '2027-03-01').map((s) => s.data);
    return { vecchie, strumento, rate: scadenze.filter((s) => /rata fissa 2027/.test(s.descrizione)).length };
  };
  assert.deepEqual(await date('2027-01-05'), { vecchie: ['2027-01-25', '2027-02-16'], strumento: ['2027-02-16'], rate: 4 });
  assert.deepEqual(await date('2027-02-01'), { vecchie: ['2027-02-16'], strumento: ['2027-02-16'], rate: 4 });
  assert.deepEqual(await date('2027-02-17'), { vecchie: [], strumento: [], rate: 4 });
});

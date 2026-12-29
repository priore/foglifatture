// Flusso utente: Impostazioni → Regole fiscali sulle rotte vere (stato, conferma, fonti, proposte,
// pacchetto scaricato, controllo fonti). Nessuna rete: le fonti ufficiali rispondono da un finto fetch,
// le notifiche desktop sono intercettate e le rotte che chiamano l'AI si provano solo nel rifiuto locale.
import { test, before, after, beforeEach, afterEach, mock } from 'node:test';
import assert from 'node:assert/strict';
import { readFile, rm } from 'node:fs/promises';
import path from 'node:path';
import notifier from 'node-notifier';
import { creaAmbiente } from './ambiente.js';
import { popolaModello } from './datiModello.js';
import { guardiaRete } from './guardie.js';

const R = '/api/regole-fiscali';
const ANNO = 2026;
const INCLUSO = JSON.parse(await readFile(new URL(`../data/regole/${ANNO}.json`, import.meta.url), 'utf-8'));
const REGISTRO = JSON.parse(await readFile(new URL('../data/fonti/registro.json', import.meta.url), 'utf-8'));

let amb, guardia, store, notifiche, fetchPrima;
let cambiate = new Set(); // URL di fonti il cui contenuto è «cambiato»
let trattieni = null; // promessa che tiene aperto il controllo in corso
let richiesteFonti = 0;
let configIniziale;

before(async () => {
  mock.timers.enable({ apis: ['Date'], now: Date.parse(`${ANNO}-12-09T10:00:00Z`) }); // il monitoraggio usa l'anno corrente
  // «notify» è un getter sul prototipo: una proprietà propria lo copre, nessuna notifica desktop vera.
  notifiche = mock.fn((_o, fatto) => fatto(null));
  Object.defineProperty(notifier, 'notify', { value: notifiche, configurable: true });
  guardia = guardiaRete();
  amb = await creaAmbiente({ route: ['config', 'timesheet', 'invoice', 'regoleFiscali'] });
  await popolaModello(amb);
  store = await import('../lib/jsonStore.js');
  configIniziale = await store.readJson('config.json');
  fetchPrima = globalThis.fetch;
  const fonti = new Set(REGISTRO.flatMap((v) => [v.url, v.urlDownload]).filter(Boolean));
  const pdf = new Set(REGISTRO.filter((v) => v.formato === 'pdf').flatMap((v) => [v.url, v.urlDownload]).filter(Boolean));
  globalThis.fetch = async (url, init) => {
    if (!fonti.has(String(url))) return fetchPrima(url, init);
    richiesteFonti++;
    await trattieni;
    if (pdf.has(String(url))) return { ok: false, status: 503 }; // fonti PDF non disponibili: il controllo le salta
    const testo = Buffer.from(`<html><body>${cambiate.has(String(url)) ? 'testo nuovo' : 'testo'}</body></html>`);
    return { ok: true, status: 200, url: String(url), headers: new Headers({ 'content-type': 'text/html' }), arrayBuffer: async () => testo };
  };
});
after(async () => {
  globalThis.fetch = fetchPrima;
  guardia.ripristina();
  delete notifier.notify;
  mock.timers.reset();
  await amb.chiudi();
});
// Ogni test parte da regole mai confermate, senza controlli fonti precedenti e con la configurazione del modello.
beforeEach(async () => {
  for (const nome of ['regole-attive', 'regole-proposte', 'regole-scaricate']) await rm(path.join(amb.dati, nome), { recursive: true, force: true });
  for (const nome of ['fonti-ultimi-hash.json', 'fonti-cambiate.json', 'monitoraggio-ultimo-controllo.json']) await rm(path.join(amb.dati, nome), { force: true });
  await store.writeJson('config.json', configIniziale);
  cambiate = new Set();
  trattieni = null;
  notifiche.mock.resetCalls();
});

// Nessuna richiesta verso la rete in nessun test, non solo in quello del controllo fonti.
afterEach(() => assert.deepEqual(guardia.violazioni, []));

const get = (p = '') => amb.api('GET', R + p);
const post = (p, corpo) => amb.api('POST', R + p, corpo);
const suDisco = (p) => store.readJson(p);
const proposta = (valore) => ({ 'bollo.importo': { campo: 'bollo.importo', valoreProposto: valore, citazione: 'testo di prova', idFonte: 'dpr633-72' } });

test('prima volta: regole da confermare, con banner e fonti; conferma e riconferma', async () => {
  const annoInElenco = async () => (await get()).corpo.find((a) => a.anno === ANNO);
  assert.equal((await annoInElenco()).confermato, false);
  assert.equal((await get('/stato')).corpo.aggiornamentoDisponibile, true);
  const prima = (await get(`/${ANNO}`)).corpo;
  assert.equal(prima.aggiornate, false);
  assert.match(prima.banner, /non ancora confermate/);
  assert.equal(prima.cripto.aliquotaPlusvalenze, 33);
  assert.match(prima.cripto.fonti.aliquotaPlusvalenze.riferimento, /L\. 207\/2024 art\. 1 c\. 24/);
  assert.deepEqual((await get(`/${ANNO}/differenze`)).corpo.map((d) => d.campo), ['stato']);
  assert.equal(await suDisco(`regole-attive/${ANNO}.json`), null);

  for (let giro = 0; giro < 2; giro++) assert.equal((await post(`/${ANNO}/conferma`)).stato, 200);
  const attive = await suDisco(`regole-attive/${ANNO}.json`);
  assert.deepEqual(attive.cripto, INCLUSO.cripto);
  assert.ok(attive.confermatoIl);
  const dopo = (await get(`/${ANNO}`)).corpo;
  assert.equal(dopo.aggiornate, true);
  assert.equal(dopo.banner, null);
  assert.deepEqual((await get(`/${ANNO}/differenze`)).corpo, []);
  assert.equal((await annoInElenco()).confermato, true);
  const stato = (await get('/stato')).corpo; // riguarda l'anno più recente disponibile
  assert.equal(stato.annoAttivo, stato.annoDisponibile === ANNO ? ANNO : null);
});

test('due conferme insieme: il file resta integro', async () => {
  const esiti = await Promise.all([post(`/${ANNO}/conferma`), post(`/${ANNO}/conferma`)]);
  assert.deepEqual(esiti.map((e) => e.stato), [200, 200]);
  assert.deepEqual((await suDisco(`regole-attive/${ANNO}.json`)).bollo, INCLUSO.bollo);
});

test('anni e richieste non validi: rifiutati senza scrivere', async () => {
  assert.equal((await get('/abc')).stato, 400);
  assert.equal((await get('/abc/differenze')).stato, 400);
  for (const p of ['/abc/conferma', '/1999/conferma', '/abc/conferma-proposte', '/abc/scarta-proposte']) assert.equal((await post(p)).stato, 400, p);
  assert.equal(await suDisco('regole-attive/1999.json'), null);
  assert.equal((await post(`/${ANNO}/spiega-diff`)).stato, 400, 'niente da spiegare: nessuna chiamata AI');
});

test('anno successivo non ancora disponibile: usa l\'ultimo confermato con avviso', async () => {
  await post(`/${ANNO}/conferma`);
  const r = (await get('/2099')).corpo;
  assert.equal(r.anno, ANNO);
  assert.equal(r.aggiornate, false);
  assert.equal(r.provvisorie, true);
  assert.equal(r.banner, `Regole 2099 non ancora pubblicate: stime con le regole ${ANNO}.`); // nessun pacchetto 2099: niente da confermare
});

test('estratto della fonte: testo archiviato, richieste incomplete rifiutate', async () => {
  const { citazione } = INCLUSO.cripto.fonti.aliquotaPlusvalenze;
  const r = await get(`/fonti/l207-2024/estratto?citazione=${encodeURIComponent(citazione)}`);
  assert.equal(r.stato, 200);
  assert.match(r.corpo.estratto.brano, /aliquota del 33 per cento/);
  assert.equal((await get('/fonti/l207-2024/estratto')).stato, 400);
  assert.equal((await get('/fonti/inesistente/estratto?citazione=x')).stato, 404);
});

test('regole confermate con le vecchie chiavi: fonti aggiornate, valori invariati', async () => {
  await post(`/${ANNO}/conferma`);
  const attive = await suDisco(`regole-attive/${ANNO}.json`);
  attive.cripto.fonti = { aliquota33: { riferimento: 'vecchia' } };
  attive.cripto.franchigia = 2000;
  await store.writeJson(`regole-attive/${ANNO}.json`, attive);

  const r = (await get(`/${ANNO}`)).corpo;
  assert.deepEqual(r.cripto.fonti.aliquotaPlusvalenze, INCLUSO.cripto.fonti.aliquotaPlusvalenze);
  assert.equal(r.cripto.franchigia, 2000);
  assert.equal(r.cripto.fonti.franchigia, undefined, 'valore diverso dal pacchetto: nessuna fonte che parli di un altro valore');
  assert.deepEqual(await suDisco(`regole-attive/${ANNO}.json`), attive, 'la lettura non riscrive il file');
});

test('pacchetto scaricato più recente: proposto nelle differenze, attivo solo dopo la conferma', async () => {
  await post(`/${ANNO}/conferma`);
  const scaricato = structuredClone(INCLUSO);
  scaricato.verificatoIl = '2099-01-01';
  scaricato.bollo.importo = 3;
  scaricato.cripto.fonti.aliquotaPlusvalenze.riferimento = 'fonte scaricata';
  await store.writeJson(`regole-scaricate/${ANNO}.json`, scaricato);

  const prima = (await get(`/${ANNO}`)).corpo;
  assert.equal(prima.bollo.importo, INCLUSO.bollo.importo);
  assert.notEqual(prima.cripto.fonti.aliquotaPlusvalenze.riferimento, 'fonte scaricata');
  assert.ok((await get(`/${ANNO}/differenze`)).corpo.some((d) => d.campo === 'bollo.importo' && d.nuovo === 3));

  await post(`/${ANNO}/conferma`);
  const dopo = (await get(`/${ANNO}`)).corpo;
  assert.equal(dopo.bollo.importo, 3);
  assert.equal(dopo.cripto.fonti.aliquotaPlusvalenze.riferimento, 'fonte scaricata');
});

test('proposte del monitoraggio: viste, applicate, scartate; non prima della conferma', async () => {
  await store.writeJson(`regole-proposte/${ANNO}.json`, proposta(3));
  assert.equal((await post(`/${ANNO}/conferma-proposte`)).stato, 400);
  assert.equal(await suDisco(`regole-attive/${ANNO}.json`), null);

  await post(`/${ANNO}/conferma`);
  assert.ok((await get(`/${ANNO}/differenze`)).corpo.some((d) => d.origine === 'proposta' && d.nuovo === 3));
  assert.equal((await get('/monitoraggio/stato')).corpo.proposte.length, 1);
  assert.deepEqual((await post(`/${ANNO}/conferma-proposte`)).corpo, { applicate: 1 });
  assert.equal((await suDisco(`regole-attive/${ANNO}.json`)).bollo.importo, 3);
  assert.deepEqual((await post(`/${ANNO}/conferma-proposte`)).corpo, { applicate: 0 }, 'secondo clic');

  await store.writeJson(`regole-proposte/${ANNO}.json`, proposta(5));
  assert.deepEqual((await post(`/${ANNO}/scarta-proposte`)).corpo, { scartate: 1 });
  assert.deepEqual((await post(`/${ANNO}/scarta-proposte`)).corpo, { scartate: 0 });
  assert.equal((await suDisco(`regole-attive/${ANNO}.json`)).bollo.importo, 3);
});

test('«Controlla ora»: prima base di confronto, poi fonte modificata; due clic insieme', async () => {
  let rilascia;
  trattieni = new Promise((ok) => { rilascia = ok; });
  const prima = richiesteFonti;
  const primo = post('/monitoraggio/controlla-ora');
  try {
    for (let i = 0; i < 400 && richiesteFonti === prima; i++) await new Promise((ok) => setTimeout(ok, 5));
    assert.ok(richiesteFonti > prima, 'il primo controllo non ha chiesto nessuna fonte');
    assert.deepEqual((await post('/monitoraggio/controlla-ora')).corpo, { saltato: true });
  } finally {
    rilascia(); // mai una richiesta in sospeso, anche se il test fallisce
  }
  assert.deepEqual((await primo).corpo, { nuoveCambiate: 0, proposteAggiunte: 0 });
  let stato = (await get('/monitoraggio/stato')).corpo;
  assert.deepEqual(stato.fonteCambiate, []);
  assert.ok(stato.ultimoControllo);

  // Fonte senza testo archiviato: il cambio si rileva senza interpellare l'AI.
  const voce = REGISTRO.find((v) => !v.file && v.formato === 'html' && (v.url || v.urlDownload));
  assert.ok(voce, 'il registro non ha più fonti HTML senza testo archiviato');
  cambiate.add(voce.urlDownload ?? voce.url);
  // Il modello dati ha le notifiche spente: qui si accendono, per vedere l'avviso (intercettato).
  await store.writeJson('config.json', { ...(await suDisco('config.json')), notifiche: { abilitate: true } });
  assert.deepEqual((await post('/monitoraggio/controlla-ora')).corpo, { nuoveCambiate: 1, proposteAggiunte: 0 });
  stato = (await get('/monitoraggio/stato')).corpo;
  assert.deepEqual(stato.fonteCambiate.map((f) => f.id), [voce.id]);
  assert.deepEqual((await post('/monitoraggio/controlla-ora')).corpo, { nuoveCambiate: 0, proposteAggiunte: 0 });
  for (let i = 0; i < 100 && !notifiche.mock.callCount(); i++) await new Promise((ok) => setTimeout(ok, 20)); // invio non atteso dal controllo
  await new Promise((ok) => setTimeout(ok, 200)); // tempo per un eventuale avviso di troppo
  assert.equal(notifiche.mock.callCount(), 1, 'una sola notifica, per la fonte modificata');
  assert.equal(notifiche.mock.calls[0].arguments[0].title, 'Fonti normative modificate');
});

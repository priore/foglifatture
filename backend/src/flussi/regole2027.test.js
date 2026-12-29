// Flusso utente: chi ha confermato il 2026 apre l'app a gennaio 2027 con il pacchetto 2027 incluso.
import { test, before, after, mock } from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { creaAmbiente } from './ambiente.js';
import { guardiaRete } from './guardie.js';
import { popolaModello } from './datiModello.js';
import { verificaCitazione, registro } from '../services/fontiNormativeService.js';
import { validaPacchetto } from '../services/regoleFiscaliService.js';

const pacchetto = async (anno) => JSON.parse(await readFile(new URL(`../data/regole/${anno}.json`, import.meta.url), 'utf-8'));
const R = '/api/regole-fiscali';
let amb, guardia, store;
const get = async (p) => { const r = await amb.api('GET', p); assert.equal(r.stato, 200, `${p}: ${r.testo.slice(0, 200)}`); return r.corpo; };
const conferma = async (anno) => assert.equal((await amb.api('POST', `${R}/${anno}/conferma`)).stato, 200);
const piano = (anno) => get(`/api/forfettario/versamenti-stimati?anno=${anno}`);

before(async () => {
  mock.timers.enable({ apis: ['Date'], now: new Date('2027-01-05T10:00:00Z') });
  guardia = guardiaRete();
  amb = await creaAmbiente({ route: ['config', 'timesheet', 'invoice', 'forfettario', 'regoleFiscali'] });
  await popolaModello(amb);
  store = await import('../lib/jsonStore.js');
  await conferma(2026);
});
after(async () => { mock.timers.reset(); guardia.ripristina(); await amb.chiudi(); });

test('pacchetto 2027: valido, fonti nel registro e citazioni nel testo archiviato, nessun blocco non pubblicato', async () => {
  const p = await pacchetto(2027);
  validaPacchetto(p);
  assert.equal(p.anno, 2027);
  // Le build senza questo codice leggono i righi solo dal pacchetto dell'anno.
  assert.deepEqual(p.dichiarazione, (await pacchetto(2026)).dichiarazione);
  assert.ok(p.daConfermare.some((d) => d.campo === 'dichiarazione'));
  assert.equal(p.scadenze.proroga2026, undefined);
  assert.deepEqual(p.scadenze.inpsGestioneSeparata, { mese: 6, giorno: 30 });
  const ids = new Set((await registro()).map((v) => v.id));
  const fonti = [];
  const raccogli = (o) => Object.entries(o ?? {}).forEach(([k, v]) => {
    if (k === 'fonti') fonti.push(...Object.values(v));
    else if (v && typeof v === 'object') raccogli(v);
  });
  raccogli(p);
  for (const f of fonti) {
    assert.ok(ids.has(f.id), f.id);
    if (!f.citazione) continue;
    const { trovata, motivazione } = await verificaCitazione(f.id, f.citazione);
    assert.ok(trovata || motivazione === 'testo non archiviato', `${f.id}: ${f.citazione}`);
  }
  // Ogni voce da confermare indica un campo che esiste.
  for (const { campo, motivo } of p.daConfermare) {
    assert.ok(motivo, campo);
    assert.notEqual(campo.split('.').reduce((o, k) => o?.[k], p), undefined, campo);
  }
});

test('prima della conferma 2027: valgono le regole 2026 confermate, con invito a confermare', async () => {
  const r = await get(`${R}/2027`);
  assert.deepEqual([r.anno, r.aggiornate, r.provvisorie], [2026, false, true]);
  assert.match(r.banner, /2027 non ancora confermate/);
  const stato = await get(`${R}/stato`);
  assert.deepEqual([stato.annoDisponibile, stato.aggiornamentoDisponibile], [2027, true]);
});

test('dopo la conferma 2027 i valori non pubblicati restano provvisori; il piano 2026 cambia solo nell\'avviso INPS', async () => {
  const prima = await piano(2026);
  // 2027 incluso ma non confermato: le regole ci sono, manca la conferma.
  assert.ok(prima.avvisi.includes('Regole 2027 non ancora confermate: acconti INPS 2027 calcolati con l\'aliquota 2026.'), prima.avvisi.join(' | '));
  await conferma(2027);
  const r = await get(`${R}/2027`);
  assert.deepEqual([r.anno, r.aggiornate, r.provvisorie], [2027, true, true]);
  assert.match(r.banner, /^Regole 2027 provvisorie: .*INPS.*legge di bilancio/);

  const dopo = await piano(2026);
  assert.deepEqual(dopo.scadenze, prima.scadenze);
  assert.deepEqual(dopo.crediti, prima.crediti);
  const inps = /INPS 2027.*non ancora|non ancora.*INPS 2027/;
  assert.ok(dopo.avvisi.some((a) => inps.test(a)), dopo.avvisi.join(' | '));
  assert.deepEqual(dopo.avvisi.filter((a) => !inps.test(a)), prima.avvisi.filter((a) => !inps.test(a)));

  const p27 = await piano(2027);
  assert.equal(p27.regole.provvisorie, true);
  assert.ok(p27.avvisi.includes(r.banner));
  // Il 2028 non ha un pacchetto: le regole in uso sono di un altro anno, anche se hanno valori da confermare.
  assert.ok(p27.avvisi.includes('Regole 2028 non ancora disponibili: acconti INPS 2028 calcolati con l\'aliquota 2027.'), p27.avvisi.join(' | '));
  assert.ok(!p27.avvisi.some((a) => /INPS 2028 non ancora pubblicati/.test(a)));
  assert.equal((await get('/api/forfettario/dashboard?anno=2027')).anno, 2027);
  const prospetto = await get('/api/forfettario/dichiarazione?anno=2027');
  assert.ok(prospetto.avvisi.includes(r.banner));
  assert.ok(prospetto.avvisi.some((a) => /anno d'imposta 2025/.test(a)), 'righi dell\'ultimo modello, dichiarati');
});

test('2027 corretto scaricato dopo la conferma: proposto, e una volta confermato non è più provvisorio', async () => {
  const corretto = await pacchetto(2027);
  delete corretto.daConfermare;
  corretto.verificatoIl = '2027-02-10';
  corretto.inpsGestioneSeparata.massimale += 1000;
  await store.writeJson('regole-scaricate/2027.json', corretto);
  const diff = (await get(`${R}/2027/differenze`)).map((d) => d.campo);
  assert.ok(diff.includes('daConfermare') && diff.includes('inpsGestioneSeparata.massimale'), diff.join());
  await conferma(2027);
  const r = await get(`${R}/2027`);
  assert.deepEqual([r.provvisorie, r.banner], [false, null]);
  // Il 2028 non ha un pacchetto.
  const { avvisi } = await piano(2027);
  assert.ok(avvisi.includes('Regole 2028 non ancora disponibili: acconti INPS 2028 calcolati con l\'aliquota 2027.'), avvisi.join(' | '));
});

test('anno prima del primo pacchetto: vale il primo disponibile con il banner; mai un successivo se ne esiste uno uguale o precedente', async () => {
  await store.writeJson('regole-attive/2026.json', null);
  await store.writeJson('regole-attive/2027.json', null);
  const prima = await get(`${R}/2025`);
  assert.deepEqual([prima.anno, prima.aggiornate], [2026, false]);
  assert.match(prima.banner, /non ancora confermate.*2026/);
  assert.equal((await get(`${R}/2026`)).anno, 2026);
  assert.equal((await get(`${R}/2030`)).anno, 2027);
});

test('daConfermare malformato: il pacchetto è rifiutato; assente o ben formato è accettato', async () => {
  const p = await pacchetto(2027);
  for (const daConfermare of [undefined, []]) validaPacchetto({ ...p, daConfermare });
  for (const daConfermare of [null, 'x', {}, [null], ['x'], [{ campo: 'a' }], [{ campo: 1, motivo: 'm' }]]) {
    assert.throws(() => validaPacchetto({ ...p, daConfermare }), /daConfermare/, JSON.stringify(daConfermare));
  }
});

test('bollo: IV trimestre 2026 al 1° marzo 2027, IV trimestre 2027 al 29 febbraio 2028', async () => {
  const { dataScadenzaBollo } = await import('../services/bolloTrimestrale.js');
  for (const anno of [2026, 2027]) {
    const sc = (await pacchetto(anno)).bollo.scadenze.quartoTrimestre;
    assert.equal(dataScadenzaBollo(sc, anno), anno === 2026 ? '2027-03-01' : '2028-02-29');
  }
  assert.deepEqual(guardia.violazioni, []);
});

// Archivio JSON: file mancante, file corrotto, scritture concorrenti, avviso dopo la scrittura.
import { test, after } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, rm, readFile, writeFile, mkdir } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { setDataDir, setDopoScrittura, readJson, writeJson, eliminaJson, listKeys, listNomi } from './jsonStore.js';

const dir = await mkdtemp(path.join(os.tmpdir(), 'jsonstore-'));
setDataDir(dir);
after(async () => { setDopoScrittura(null); await rm(dir, { recursive: true, force: true }); });
const grezzo = (f) => readFile(path.join(dir, f), 'utf-8');

test('file o cartella mancanti: valore predefinito, elenco vuoto, eliminazione senza errore', async () => {
  assert.equal(await readJson('non-esiste.json'), null);
  assert.deepEqual(await readJson('nessuna/cartella.json', { a: 1 }), { a: 1 });
  assert.deepEqual(await listNomi('nessuna'), []);
  assert.deepEqual(await listKeys('nessuna', /x/), []);
  await eliminaJson('non-esiste.json');
});

test('file corrotto, troncato o vuoto: errore (mai il valore predefinito) e file intatto', async () => {
  for (const contenuto of ['{"clienti":[', 'non json', '']) {
    await writeFile(path.join(dir, 'rotto.json'), contenuto);
    await assert.rejects(readJson('rotto.json', { predefinito: true }), SyntaxError);
    assert.equal(await grezzo('rotto.json'), contenuto);
  }
});

test('errore di lettura diverso da «mancante»: non diventa il valore predefinito', async () => {
  await mkdir(path.join(dir, 'cartella.json'));
  await assert.rejects(readJson('cartella.json', {}), { code: 'EISDIR' });
});

test('scrittura: crea le cartelle, indenta, sovrascrive per intero', async () => {
  await writeJson('a/b/c.json', { testo: 'x'.repeat(100) });
  await writeJson('a/b/c.json', { n: 1 });
  assert.equal(await grezzo('a/b/c.json'), '{\n  "n": 1\n}');
});

test('dato non serializzabile: errore e il file precedente resta', async () => {
  await writeJson('tiene.json', { n: 1 });
  const ciclo = {}; ciclo.io = ciclo;
  await assert.rejects(writeJson('tiene.json', ciclo), TypeError);
  assert.deepEqual(await readJson('tiene.json'), { n: 1 });
});

test('scritture concorrenti su file diversi: tutte salvate', async () => {
  await Promise.all(Array.from({ length: 30 }, (_, i) => writeJson(`molti/${i}.json`, { i })));
  assert.equal((await listNomi('molti')).length, 30);
  for (let i = 0; i < 30; i++) assert.deepEqual(await readJson(`molti/${i}.json`), { i });
});

// Comportamento attuale: nessun blocco tra lettura e scrittura, chi aggiorna lo stesso file deve serializzare da sé
// (come fanno numerazione ed emissione).
test('leggi-modifica-scrivi concorrenti sullo stesso file: resta un solo aggiornamento', async () => {
  await writeJson('conta.json', { n: 0 });
  // Entrambi leggono prima che uno dei due scriva: l'ordine è imposto, non lasciato ai tempi del disco.
  const letti = await Promise.all([readJson('conta.json'), readJson('conta.json')]);
  for (const { n } of letti) await writeJson('conta.json', { n: n + 1 });
  assert.deepEqual(await readJson('conta.json'), { n: 1 });
});

test('avviso dopo scrittura ed eliminazione: percorso relativo; il suo errore non fa fallire; nessun avviso se la scrittura fallisce', async () => {
  const visti = [];
  setDopoScrittura((p) => { visti.push(p); throw new Error('ascoltatore rotto'); });
  await writeJson('x/avviso.json', 1);
  assert.equal(await readJson('x/avviso.json'), 1);
  await eliminaJson('x/avviso.json');
  assert.equal(await readJson('x/avviso.json'), null);
  assert.deepEqual(visti, ['x/avviso.json', 'x/avviso.json']);
  await assert.rejects(writeJson('cartella.json', 1), { code: 'EISDIR' });
  assert.equal(visti.length, 2);
});

test('scrittura ed eliminazione fuori dall\'archivio: rifiutate con 400', async () => {
  await assert.rejects(writeJson('../fuori.json', 1), { status: 400 });
  await assert.rejects(eliminaJson('../fuori.json'), { status: 400 });
});

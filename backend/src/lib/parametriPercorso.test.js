import { test } from 'node:test';
import assert from 'node:assert/strict';
import { verificaChiaveMese, erroreParametro } from './parametriPercorso.js';
import { rispostaErroreClient } from './erroriHttp.js';
import { idrataFile } from './jsonStore.js';
import { annullabileEntro } from '../services/f24StateService.js';

test('verificaChiaveMese: accetta valori validi, rifiuta anno/mese/cliente sbagliati con status 400', () => {
  verificaChiaveMese(2026, 3, 'cli-it-0001');
  verificaChiaveMese('2026', '03', 'a1b2c3d4-0000-4000-8000-000000000000');
  verificaChiaveMese(2026, 3, 'cliente.vecchio_1 è');
  for (const [a, m, c] of [['abc', 3, 'x'], [2026, 13, 'x'], [2026, 0, 'x'], ['0005', 3, 'x'], [9999, 3, 'x'], [2026, 3, '../x'], [2026, 3, 'a/b'], [2026, 3, ''], [2026, 3, 'a\\b'], [2026, 3, 'a\0b'], [2026, 3, '€'.repeat(128)], [2026, 3, '😀'.repeat(64)], [2026, 3, undefined], [2026, 3, null], [2026, 3, 'x'.repeat(129)], [2026, 3, 'a:b'], [2026, 3, 'a*b']]) {
    assert.throws(() => verificaChiaveMese(a, m, c), { status: 400, expose: true }, `${a}/${m}/${c}`);
  }
});

test('rispostaErroreClient: 4xx con messaggio solo se esponibile, JSON malformato 400, il resto null', () => {
  assert.deepEqual(rispostaErroreClient(erroreParametro('Anno non valido')), { stato: 400, errore: 'Anno non valido' });
  assert.equal(rispostaErroreClient(new Error('Unexpected end of form')).stato, 400);
  assert.equal(rispostaErroreClient(new Error('Malformed part header')).stato, 400);
  assert.deepEqual(rispostaErroreClient({ type: 'entity.parse.failed', status: 400, message: 'interno' }), { stato: 400, errore: 'Corpo della richiesta non valido: JSON atteso' });
  assert.deepEqual(rispostaErroreClient({ status: 413, expose: true, type: 'entity.too.large', message: 'request entity too large' }), { stato: 413, errore: 'request entity too large' });
  assert.equal(rispostaErroreClient({ status: 400, message: 'dettaglio di una libreria' }), null);
  assert.equal(rispostaErroreClient({ status: 401, message: 'upstream Dropbox' }), null);
  assert.equal(rispostaErroreClient({ status: 429, expose: true, message: 'upstream senza type' }), null);
  assert.equal(rispostaErroreClient(new Error('boom')), null);
  assert.equal(rispostaErroreClient({ status: 500, message: 'x' }), null);
});

test('jsonStore: listKeys e listEstranei rifiutano cartelle fuori dall\'archivio', async () => {
  const { listKeys, listEstranei } = await import('./jsonStore.js');
  await assert.rejects(listKeys('../'), { status: 400 });
  await assert.rejects(listEstranei('../../x', /./), { status: 400 });
});

test('annullabileEntro: data non valida → errore 400, non ciclo infinito', () => {
  assert.throws(() => annullabileEntro('NaN-06-30'), { status: 400 });
  assert.throws(() => annullabileEntro('abc'), { status: 400 });
  for (const v of ['2026-02-31', '2026-13-01']) assert.throws(() => annullabileEntro(v), { status: 400 });
  for (const v of [undefined, null, 20260630]) assert.throws(() => annullabileEntro(v), { status: 400 });
  assert.equal(annullabileEntro('2026-06-30'), '2026-06-25');
});

test('idrataFile: letture concorrenti dello stesso file condividono un solo helper; al massimo 4 insieme', async (t) => {
  if (process.platform !== 'darwin') return t.skip('solo macOS');
  let attivi = 0, massimo = 0, lanci = 0;
  const esegui = async () => { lanci++; attivi++; massimo = Math.max(massimo, attivi); await new Promise((r) => setTimeout(r, 20)); attivi--; };
  const stesso = await Promise.all([idrataFile('/c/a', esegui), idrataFile('/c/a', esegui), idrataFile('/c/a', esegui)]);
  assert.deepEqual(stesso, [true, true, true]);
  assert.equal(lanci, 1);
  lanci = 0;
  await Promise.all(Array.from({ length: 12 }, (_, i) => idrataFile(`/c/f${i}`, esegui)));
  assert.equal(lanci, 12);
  assert.ok(massimo <= 4, `helper contemporanei: ${massimo}`);
});

test('idrataFile: con richieste che arrivano mentre la coda si svuota il picco resta ≤ 4', async (t) => {
  if (process.platform !== 'darwin') return t.skip('solo macOS');
  let attivi = 0, massimo = 0;
  const esegui = async () => { attivi++; massimo = Math.max(massimo, attivi); await new Promise((r) => setTimeout(r, 5)); attivi--; };
  const tutte = [];
  for (let i = 0; i < 40; i++) { tutte.push(idrataFile(`/c/g${i}`, esegui)); if (i % 3 === 0) await new Promise((r) => setImmediate(r)); }
  await Promise.all(tutte);
  assert.ok(massimo <= 4, `picco ${massimo}`);
});

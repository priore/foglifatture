import { test, after } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, rm } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { setDataDir, writeJson, readJson } from '../lib/jsonStore.js';
import { getTimesheet, saveTimesheet } from './timesheetService.js';

const C = 'cliente-1';
const FILE = `timesheets/2026-03-${C}.json`;
const ore = (inizio) => [{ giorno: 1, inizioMattina: inizio, fineMattina: '13:00' }];

const cartelle = [];
async function archivio() {
  cartelle.push(await mkdtemp(path.join(os.tmpdir(), 'timesheet-')));
  setDataDir(cartelle.at(-1));
}
after(() => Promise.all(cartelle.map((c) => rm(c, { recursive: true, force: true }))));

test('mese mai salvato e file senza rev si leggono con rev 0', async () => {
  await archivio();
  assert.equal((await getTimesheet(2026, 3, C)).rev, 0);
  await writeJson(FILE, { anno: 2026, mese: 3, clienteId: C, giorni: ore('09:00') });
  assert.equal((await getTimesheet(2026, 3, C)).rev, 0);
  assert.equal((await saveTimesheet(2026, 3, C, ore('08:00'), 0)).rev, 1);
});

test('salvataggio senza rev: scrive sempre e avanza la revisione, i campi sconosciuti restano', async () => {
  await archivio();
  await writeJson(FILE, { anno: 2026, mese: 3, clienteId: C, giorni: [], rev: 4, extra: 'resta' });
  await saveTimesheet(2026, 3, C, ore('09:00'));
  assert.deepEqual(await readJson(FILE), { anno: 2026, mese: 3, clienteId: C, giorni: ore('09:00'), rev: 5, extra: 'resta' });
});

test('revisione diversa: conflitto e file invariato (anche se il file non esiste)', async () => {
  await archivio();
  assert.deepEqual(await saveTimesheet(2026, 3, C, ore('09:00'), 2), { conflitto: true, attuale: null });
  assert.equal(await readJson(FILE, null), null);
  await saveTimesheet(2026, 3, C, ore('09:00'), 0);
  const prima = await readJson(FILE);
  const esito = await saveTimesheet(2026, 3, C, ore('10:00'), 0);
  assert.equal(esito.conflitto, true);
  assert.deepEqual(esito.attuale, prima);
  assert.deepEqual(await readJson(FILE), prima);
});

test('due salvataggi insieme con la stessa revisione: uno scrive, l\'altro va in conflitto', async () => {
  await archivio();
  const [a, b] = await Promise.all([saveTimesheet(2026, 3, C, ore('08:00'), 0), saveTimesheet(2026, 3, C, ore('10:00'), 0)]);
  assert.equal(a.rev, 1);
  assert.equal(b.conflitto, true);
  assert.deepEqual((await readJson(FILE)).giorni, ore('08:00'));
});

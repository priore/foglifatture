import { test, mock } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, mkdirSync, writeFileSync, readFileSync, existsSync, rmSync } from 'node:fs';
import { gzipSync } from 'node:zlib';
import { randomBytes, scryptSync, createCipheriv } from 'node:crypto';
import os from 'node:os';
import path from 'node:path';

mock.module('../lib/logger.js', { exports: { logger: { info() {}, error() {} } } });
mock.module('../lib/notifier.js', { exports: { notifica() {} } });

const { setDataDir } = await import('../lib/jsonStore.js');
const { creaBackup, ripristinaBackup, percorsoBackupSicuro, CARTELLA_BACKUP_AUTOMATICI } = await import('./backupService.js');

const FILE = {
  'config.json': Buffer.from('{"a":1}'),
  'invoices/2026-8-x.json': Buffer.from('{"numero":"1"}'),
  'sotto/cartella/binario.bin': randomBytes(2_500_000), // più di due blocchi da 1 MiB
  'accenti è.json': Buffer.from('{}'),
};

function cartella(file = {}) {
  const dir = mkdtempSync(path.join(os.tmpdir(), 'ff-bks-'));
  for (const [rel, buf] of Object.entries(file)) {
    mkdirSync(path.dirname(path.join(dir, rel)), { recursive: true });
    writeFileSync(path.join(dir, rel), buf);
  }
  return dir;
}

// Backup nel formato precedente (TSBK1), per provare che resta ripristinabile.
function backupTsbk1(file, password) {
  const contenuti = Object.fromEntries(Object.entries(file).map(([k, v]) => [k, v.toString('base64')]));
  const salt = randomBytes(16);
  const iv = randomBytes(12);
  const cipher = createCipheriv('aes-256-gcm', scryptSync(password, salt, 32), iv);
  const cifrato = Buffer.concat([cipher.update(gzipSync(Buffer.from(JSON.stringify(contenuti)))), cipher.final()]);
  return Buffer.concat([Buffer.from('TSBK1'), salt, iv, cipher.getAuthTag(), cifrato]);
}

function verifica(dir, file) {
  for (const [rel, buf] of Object.entries(file)) assert.deepEqual(readFileSync(path.join(dir, rel)), buf);
}

test('TSBK2: crea e ripristina, anche su più blocchi', async () => {
  const sorgente = cartella(FILE);
  const dest = cartella();
  try {
    setDataDir(sorgente);
    const backup = await creaBackup('password di prova');
    assert.equal(backup.subarray(0, 5).toString(), 'TSBK2');
    setDataDir(dest);
    assert.deepEqual(await ripristinaBackup(backup, 'password di prova'), { fileRipristinati: 4 });
    verifica(dest, FILE);
  } finally { setDataDir(null); rmSync(sorgente, { recursive: true }); rmSync(dest, { recursive: true }); }
});

test('TSBK1: i backup fatti finora si ripristinano ancora', async () => {
  const dest = cartella();
  try {
    setDataDir(dest);
    await ripristinaBackup(backupTsbk1(FILE, 'vecchia'), 'vecchia');
    verifica(dest, FILE);
  } finally { setDataDir(null); rmSync(dest, { recursive: true }); }
});

test('TSBK2: password errata, blocco alterato, troncamento e blocchi riordinati vengono rifiutati', async () => {
  const sorgente = cartella(FILE);
  const dest = cartella();
  try {
    setDataDir(sorgente);
    const backup = await creaBackup('pw');
    setDataDir(dest);
    await assert.rejects(ripristinaBackup(backup, 'altra'), /Password errata/);
    const alterato = Buffer.from(backup); alterato[alterato.length - 40] ^= 1;
    await assert.rejects(ripristinaBackup(alterato, 'pw'), /Password errata/);
    await assert.rejects(ripristinaBackup(backup.subarray(0, backup.length - 1_000_000), 'pw'));
    const testa = 29;
    const l0 = 4 + backup.readUInt32BE(testa) + 16;
    const l1 = 4 + backup.readUInt32BE(testa + l0) + 16;
    const scambiato = Buffer.concat([backup.subarray(0, testa), backup.subarray(testa + l0, testa + l0 + l1), backup.subarray(testa, testa + l0), backup.subarray(testa + l0 + l1)]);
    await assert.rejects(ripristinaBackup(scambiato, 'pw'));
    assert.equal(existsSync(path.join(dest, 'config.json')), false);
  } finally { setDataDir(null); rmSync(sorgente, { recursive: true }); rmSync(dest, { recursive: true }); }
});

test('percorsi che escono dalla cartella dati non sono sicuri', () => {
  for (const ok of ['a.json', 'a/b/c.json', 'accenti è.json']) assert.equal(percorsoBackupSicuro(ok), true, ok);
  for (const no of ['', '/x', '../x', 'a/../../x', 'a//b', './a', 'a\\b']) assert.equal(percorsoBackupSicuro(no), false, no);
});

test('i backup automatici degli ambienti embedded non entrano nel backup', async () => {
  const sorgente = cartella({ 'config.json': Buffer.from('{}'), [`${CARTELLA_BACKUP_AUTOMATICI}/vecchio.tsbk`]: randomBytes(100) });
  const dest = cartella();
  try {
    setDataDir(sorgente);
    const backup = await creaBackup('pw');
    setDataDir(dest);
    assert.deepEqual(await ripristinaBackup(backup, 'pw'), { fileRipristinati: 1 });
    assert.ok(!existsSync(path.join(dest, CARTELLA_BACKUP_AUTOMATICI)));
  } finally { setDataDir(null); rmSync(sorgente, { recursive: true }); rmSync(dest, { recursive: true }); }
});

test('leggiConRiprova: ripete la lettura su errno -11 e rilancia gli altri errori', async () => {
  const { leggiConRiprova } = await import('../lib/jsonStore.js');
  await assert.rejects(leggiConRiprova('/percorso/inesistente', 3, 1), { code: 'ENOENT' });
});

test('leggiConRiprova: riesce dopo errno -11 ripetuti, si ferma al limite di tentativi', async () => {
  const { leggiConRiprova } = await import('../lib/jsonStore.js');
  const eagain = () => Object.assign(new Error('Unknown system error -11'), { errno: -11 });
  let n = 0;
  const dopoDue = async () => { if (++n <= 2) throw eagain(); return Buffer.from('ok'); };
  assert.equal((await leggiConRiprova('x', 6, 1, dopoDue, async () => {})).toString(), 'ok');
  assert.equal(n, 3);
  let m = 0;
  await assert.rejects(leggiConRiprova('x', 3, 1, async () => { m++; throw eagain(); }, async () => {}), { errno: -11 });
  assert.equal(m, 3);
});

test('leggiConRiprova: al primo errno -11 idrata il file una sola volta e rilegge subito', async () => {
  const { leggiConRiprova } = await import('../lib/jsonStore.js');
  const eagain = () => Object.assign(new Error('Unknown system error -11'), { errno: -11 });
  const idratati = [];
  let idratato = false;
  const leggi = async () => { if (!idratato) throw eagain(); return Buffer.from('ok'); };
  const idrata = async (f) => { idratati.push(f); idratato = true; };
  assert.equal((await leggiConRiprova('/cloud/f.json', 6, 1, leggi, idrata)).toString(), 'ok');
  assert.deepEqual(idratati, ['/cloud/f.json']);
});

test('idrataFile: lancia osascript con il percorso incorporato (solo macOS)', async () => {
  const { idrataFile } = await import('../lib/jsonStore.js');
  if (process.platform !== 'darwin') return assert.equal(await idrataFile('/x'), false);
  let chiamata;
  assert.equal(await idrataFile("/c/a b'\"c.json", async (cmd, args) => { chiamata = [cmd, args]; }), true);
  assert.equal(chiamata[0], '/usr/bin/osascript');
  assert.ok(chiamata[1][3].includes(JSON.stringify("/c/a b'\"c.json")));
  assert.equal(await idrataFile('/x', async () => { throw new Error('boom'); }), false);
});

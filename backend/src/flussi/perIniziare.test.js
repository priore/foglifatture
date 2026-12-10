// Flusso utente «Per iniziare»: la checklist si spunta da sola man mano che l'utente configura l'app.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { readdir, readFile } from 'node:fs/promises';
import path from 'node:path';
import { creaAmbiente } from './ambiente.js';
import { popolaModello } from './datiModello.js';

let amb;
before(async () => { amb = await creaAmbiente({ route: ['config', 'timesheet', 'invoice', 'forfettario', 'sdi'] }); });
after(async () => { await amb?.chiudi(); });

async function impronta(cartella) {
  const voci = await readdir(cartella, { withFileTypes: true, recursive: true });
  const righe = [];
  for (const v of voci.filter((x) => x.isFile()).sort((a, b) => path.join(a.parentPath, a.name).localeCompare(path.join(b.parentPath, b.name)))) {
    const p = path.join(v.parentPath, v.name);
    righe.push(`${path.relative(cartella, p)} ${createHash('sha256').update(await readFile(p)).digest('hex')}`);
  }
  return righe.join('\n');
}
const leggi = async () => (await amb.api('GET', '/api/forfettario/per-iniziare')).corpo;
const fatti = (r) => r.passi.filter((p) => p.fatto).map((p) => p.id);

test('archivio nuovo: nessun passo fatto, nessun errore, nessun file scritto', async () => {
  const prima = await impronta(amb.dati);
  const r = await amb.api('GET', '/api/forfettario/per-iniziare');
  assert.equal(r.stato, 200);
  assert.deepEqual(fatti(r.corpo), []);
  assert.equal(await impronta(amb.dati), prima);
});

test('compilando i dati fornitore e aggiungendo un cliente i passi si spuntano', async () => {
  const salvato = await amb.api('PUT', '/api/config', {
    fornitore: { denominazione: 'Studio Esempio', partitaIva: '01234567890', regimeFiscale: 'RF19' },
    clienti: [{ id: 'cli-prova', denominazione: 'Cliente Esempio', attivo: true, tariffaOraria: 50 }],
  });
  assert.equal(salvato.stato, 200);
  assert.deepEqual(fatti(await leggi()), ['dati', 'cliente']);
});

test('PEC e backup si spuntano dal salvataggio; campi di soli spazi non contano; il cliente disattivato toglie il passo', async () => {
  await amb.api('PUT', '/api/config', { pec: { smtpHost: '   ', casellaMittente: 'studio@example.com', passwordMittente: 'segreta' } });
  assert.ok(!fatti(await leggi()).includes('pec'));
  await amb.api('PUT', '/api/config', { pec: { smtpHost: 'smtp.example.com', casellaMittente: 'studio@example.com', passwordMittente: 'segreta' }, backup: { abilitato: true, percorsoDestinazione: path.join(amb.dati, '..', 'bk-prova') } });
  const dopo = fatti(await leggi());
  assert.ok(dopo.includes('pec') && dopo.includes('backup'));
  const cfg = (await amb.api('GET', '/api/config')).corpo;
  await amb.api('PUT', '/api/config', { clienti: cfg.clienti.map((c) => ({ ...c, attivo: false })) });
  assert.ok(!fatti(await leggi()).includes('cliente'));
  await Promise.all([amb.api('PUT', '/api/config', { clienti: cfg.clienti }), leggi(), leggi()]);
  assert.ok(fatti(await leggi()).includes('cliente'));
});

test('modello completo con fatture: la checklist non scrive sul disco, tutto riletto uguale anche in parallelo', async () => {
  await popolaModello(amb);
  const prima = await impronta(amb.dati);
  const risposte = await Promise.all([leggi(), leggi(), leggi()]);
  for (const r of risposte) assert.deepEqual(r, risposte[0]);
  assert.ok(fatti(risposte[0]).includes('fattura'));
  assert.equal(await impronta(amb.dati), prima);
});

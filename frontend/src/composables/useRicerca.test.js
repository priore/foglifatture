import { test } from 'node:test';
import assert from 'node:assert/strict';
import { costruisciVoci, filtraVoci } from './useRicerca.js';
import { PASSO_BACKUP } from '../wizardImportaStoricoPassi.js';

const clienti = [{ id: 'c1', denominazione: 'Società Èxample Srl' }, { id: 'c2', denominazione: 'Beta SpA' }];
const documenti = [{ anno: 2026, mese: 1, clienteId: 'c1', numero: '7', nota: false }, { anno: 2026, mese: 3, clienteId: 'c2', numero: '12', nota: true }];
const voci = costruisciVoci({ passi: ['Fornitore', 'PEC'], clienti, documenti });

test('voci: pagine, impostazioni, clienti e documenti con destinazione', () => {
  assert.deepEqual([...new Set(voci.map((v) => v.gruppo))], ['Pagine', 'Azioni', 'Impostazioni', 'Clienti', 'Fatture']);
  const oggi = new Date();
  assert.deepEqual(filtraVoci(voci, 'nuova fatt')[0].a, { path: '/fattura', query: { anno: oggi.getFullYear(), mese: oggi.getMonth() + 1 } });
  assert.deepEqual(voci.find((v) => v.etichetta === 'PEC').a, { path: '/impostazioni', query: { passo: 'PEC' } });
  const nota = voci.find((v) => v.etichetta.startsWith('Nota di credito 12'));
  assert.equal(nota.etichetta, 'Nota di credito 12 · Beta SpA · 03/2026');
  assert.deepEqual(nota.a, { path: '/fattura', query: { anno: 2026, mese: 3, cliente: 'c2' } });
  assert.equal(voci.filter((v) => v.gruppo === 'Fatture')[0].etichetta.includes('· 03/2026'), true, 'più recenti prima');
});

test('filtro: senza accenti né maiuscole, tutte le parole, per numero o cliente', () => {
  assert.equal(filtraVoci(voci, 'exAMPLE')[0].gruppo, 'Clienti');
  assert.deepEqual(filtraVoci(voci, 'fattura 7').map((v) => v.gruppo), ['Fatture']);
  assert.equal(filtraVoci(voci, 'beta 12').length, 1);
  assert.equal(filtraVoci(voci, 'zzz').length, 0);
  assert.ok(filtraVoci(voci, '', 2).filter((v) => v.gruppo === 'Pagine').length === 2, 'taglio per gruppo');
});

test('cliente solo fatture: niente Timesheet tra le pagine', () => {
  assert.ok(!costruisciVoci({ soloFatture: true }).some((v) => v.etichetta === 'Timesheet mensile'));
  assert.ok(costruisciVoci({}).some((v) => v.etichetta === 'Timesheet mensile'));
});

test('clienti: senza campo attivo vale attivo; dei disattivati restano le fatture, non la voce cliente; documenti incompleti scartati', () => {
  const v = costruisciVoci({
    clienti: [{ id: 'a', denominazione: 'Vecchio Formato' }, { id: 'b', denominazione: 'Spento', attivo: false }],
    documenti: [{ anno: 2025, mese: 5, clienteId: 'b', numero: '3' }, { anno: 2025, mese: 5, clienteId: 'a', numero: '4' }, { mese: 5, clienteId: 'a', numero: '5' }, { anno: 2025, mese: 6, clienteId: 'cancellato', numero: '6' }],
  });
  assert.deepEqual(v.filter((x) => x.gruppo === 'Clienti').map((x) => x.etichetta), ['Vecchio Formato']);
  assert.deepEqual(v.filter((x) => x.gruppo === 'Fatture').map((x) => x.etichetta), ['Fattura 3 · Spento · 05/2025', 'Fattura 4 · Vecchio Formato · 05/2025']);
});

test('archivio vuoto: solo pagine e «Nuova fattura», nessun errore', () => {
  const v = costruisciVoci({});
  assert.ok(v.length > 0 && v.every((x) => x.gruppo === 'Pagine' || x.etichetta === 'Nuova fattura'));
  assert.deepEqual(filtraVoci([], 'x'), []);
});

test('oltre 30 documenti: il numero esatto sta in cima, anche se è il più vecchio', () => {
  const documenti = Array.from({ length: 60 }, (_, i) => ({ anno: 2020 + Math.floor(i / 12), mese: (i % 12) + 1, clienteId: 'c1', numero: String(i + 1), nota: false }));
  const v = costruisciVoci({ clienti, documenti });
  const r = filtraVoci(v, 'fattura 1');
  assert.equal(r[0].numero, '1');
  assert.ok(r.filter((x) => x.gruppo === 'Fatture').length <= 10);
});

test('il taglio è per gruppo: le fatture non spingono fuori le pagine', () => {
  const documenti = Array.from({ length: 50 }, (_, i) => ({ anno: 2026, mese: 1, clienteId: 'c1', numero: String(i + 1), nota: false }));
  const r = filtraVoci(costruisciVoci({ clienti, documenti }), 'fattur');
  assert.ok(r.some((x) => x.gruppo === 'Pagine'));
});

test('pagina «Backup e ripristino»: apre il passo del backup; chiavi (etichette) uniche', () => {
  const v = costruisciVoci({});
  const backup = v.find((x) => x.etichetta === 'Backup e ripristino');
  assert.equal(backup.a.query.passo, PASSO_BACKUP);
  assert.equal(new Set(v.map((x) => `${x.gruppo}|${x.etichetta}`)).size, v.length);
});

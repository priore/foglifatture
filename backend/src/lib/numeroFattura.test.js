import { test } from 'node:test';
import assert from 'node:assert/strict';
import { chiaveNumero, progressivoNumero, progressiviSequenza } from './numeroFattura.js';

test('progressivo: sole cifre e forme composte con l\'anno', () => {
  const casi = [['12', 12], ['0012', 12], [' 7 ', 7], ['2026', 2026], ['12/2025', 12], ['2025/12', 12], ['FPR 12/25', 12], ['25/12', 12], ['25/25', 25],
    ['2025-001', 1], ['FT-007', 7], ['12/A', 12], ['12.10', 12],
    ['S1/12', 12], ['12/S1', 12], ['S1-12/2025', 12], ['2025/S1/12', 12], ['S1/12/25', 12], ['FT12/25', 12], ['FT12/2025', 12], ['12bis', 12],
    ['S1/12/1', 12], ['S1/25', 1], ['S1', 1], ['FT12/1', 12], ['FT12/3', 12], ['12A/3', 12], ['12bis/2', 12], ['nº12/1', 12]];
  for (const [numero, atteso] of casi) assert.equal(progressivoNumero(numero, 2025), atteso, numero);
});

test('progressivo: anno nel numero diverso da quello del documento', () => {
  for (const numero of ['FT12/25', 'FPR12/25', 'FT12-25', '12bis/25']) assert.equal(progressivoNumero(numero, 2026), 12, numero);
});

test('progressivo assente: nessuna cifra, solo l\'anno, valore mancante', () => {
  for (const numero of ['FPR/A', 'FT 2025', '', null, undefined, 'NaN']) assert.equal(progressivoNumero(numero, 2025), null, String(numero));
});

test('chiave: gli zeri iniziali non distinguono, le forme composte restano distinte', () => {
  assert.equal(chiaveNumero('0012'), chiaveNumero(12));
  assert.notEqual(chiaveNumero('12/2025'), chiaveNumero('12/2026'));
  assert.notEqual(chiaveNumero('12/2025'), chiaveNumero('12'));
  assert.equal(chiaveNumero('fpr 3/25 '), chiaveNumero('FPR 3/25'));
});

test('sequenza su più anni: dei numeri composti conta solo l\'anno più recente, le sole cifre sempre', () => {
  const d = (numero, anno) => ({ numero, anno });
  const storico = [d('29/2024', 2024), d('30/2024', 2024), d('11/2025', 2025), d('12/2025', 2025)];
  assert.equal(Math.max(...progressiviSequenza(storico)), 12);
  assert.equal(Math.max(...progressiviSequenza([...storico, d('13', 2025), d('14', 2026)])), 14);
  assert.equal(Math.max(...progressiviSequenza([d('40', 2023), ...storico])), 40);
  assert.equal(Math.max(...progressiviSequenza([d('FPR', 2026), ...storico])), 12, 'un numero senza progressivo non sposta l\'anno');
  assert.deepEqual(progressiviSequenza([]), []);
});

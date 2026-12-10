import { test } from 'node:test';
import assert from 'node:assert/strict';
import { indicePasso, PASSI_IMPOSTAZIONI } from './wizardImpostazioniPassi.js';

test('indicePasso: indice, nome, non valido o fuori elenco', () => {
  const n = PASSI_IMPOSTAZIONI.value.length;
  assert.equal(indicePasso('1'), 1);
  assert.equal(indicePasso('Regole fiscali'), n - 1, 'Regole fiscali è in coda');
  assert.equal(indicePasso('PEC'), 1);
  for (const q of [undefined, '', 'Inesistente', String(n), '-1', '1.5', ['1']]) assert.equal(indicePasso(q), 0, String(q));
});

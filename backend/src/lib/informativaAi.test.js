import { test } from 'node:test';
import assert from 'node:assert/strict';
import { consensoAiValido, VERSIONE_CONSENSO_AI } from './informativaAi.js';

test('consenso valido solo con flag e versione corrente', () => {
  assert.equal(consensoAiValido({ ai: { autorizzaDatiFiscali: true, versioneConsenso: VERSIONE_CONSENSO_AI } }), true);
  assert.equal(consensoAiValido({ ai: { autorizzaDatiFiscali: true } }), false);
  assert.equal(consensoAiValido({ ai: { autorizzaDatiFiscali: true, versioneConsenso: '2000-01-01' } }), false);
  assert.equal(consensoAiValido({ ai: { autorizzaDatiFiscali: false, versioneConsenso: VERSIONE_CONSENSO_AI } }), false);
  assert.equal(consensoAiValido(undefined), false);
});

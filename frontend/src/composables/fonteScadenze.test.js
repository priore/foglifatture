import test from 'node:test';
import assert from 'node:assert/strict';
import { etichettaFonteScadenze as e } from './fonteScadenze.js';

test('etichetta per provider: web solo Gemini e Claude, il resto da confermare', () => {
  assert.equal(e('gemini-api').testo, 'verificato via Gemini');
  assert.equal(e('claude-api').testo, 'verificato via Claude');
  assert.equal(e('groq-api').testo, 'da confermare');
  assert.equal(e('base'), null);
  assert.equal(e(undefined), null);
});

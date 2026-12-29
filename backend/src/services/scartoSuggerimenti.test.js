import { test } from 'node:test';
import assert from 'node:assert/strict';
import { messaggioPerCodice } from './scartoSuggerimenti.js';

test('partita IVA: 00301 indica il fornitore, 00305 la scheda del cliente', () => {
  assert.match(messaggioPerCodice('00301'), /fornitore.*Impostazioni > Fornitore/);
  assert.match(messaggioPerCodice('00305'), /cliente.*in Clienti/);
  assert.doesNotMatch(messaggioPerCodice('00305'), /Fornitore/);
});

test('00404: non propone di rigenerare con un nuovo numero', () => {
  assert.match(messaggioPerCodice('00404'), /Fatture e Corrispettivi.*non serve inviarla di nuovo/);
  assert.match(messaggioPerCodice('00404'), /non risolve.*commercialista/);
  assert.doesNotMatch(messaggioPerCodice('00404'), /Genera fattura/);
});

test('codice non previsto: nessun testo aggiuntivo', () => {
  assert.equal(messaggioPerCodice('99999'), null);
});

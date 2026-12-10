import { test } from 'node:test';
import assert from 'node:assert/strict';
import { passiDaChiedere, cardVisibile } from './passiPerIniziare.js';

const passi = (fatti) => ['dati', 'cliente', 'pec', 'backup', 'fattura'].map((id) => ({ id, fatto: fatti.includes(id) }));

test('senza backup automatico il passo backup non si chiede', () => {
  assert.deepEqual(passiDaChiedere(passi([]), { backupAutomatico: false }).map((p) => p.id), ['dati', 'cliente', 'pec', 'fattura']);
  assert.equal(passiDaChiedere(passi([]), { backupAutomatico: true }).length, 5);
});

test('senza backup la card sparisce quando gli altri quattro passi sono fatti', () => {
  const quattro = passiDaChiedere(passi(['dati', 'cliente', 'pec', 'fattura']), { backupAutomatico: false });
  assert.equal(cardVisibile({ nascosto: false, errore: '', passi: quattro }), false);
  const cinque = passiDaChiedere(passi(['dati', 'cliente', 'pec', 'fattura']), { backupAutomatico: true });
  assert.equal(cardVisibile({ nascosto: false, errore: '', passi: cinque }), true);
});

test('la card si vede con un errore, non si vede se nascosta o senza passi', () => {
  assert.equal(cardVisibile({ nascosto: false, errore: 'x', passi: [] }), true);
  assert.equal(cardVisibile({ nascosto: true, errore: 'x', passi: passi([]) }), false);
  assert.equal(cardVisibile({ nascosto: false, errore: '', passi: [] }), false);
});

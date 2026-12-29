import { test } from 'node:test';
import assert from 'node:assert/strict';
import { dataIt, esitoInvioEmail } from './useFormati.js';

test('dataIt: data ISO in formato italiano, vuota se manca', () => {
  assert.equal(dataIt('2026-03-05'), '05/03/2026');
  assert.equal(dataIt('2026-03-05T10:00:00.000Z'), '05/03/2026');
  assert.equal(dataIt(undefined), '');
  assert.equal(dataIt('05/03/2026'), '05/03/2026');
});

test('esito email: ogni modalità ha il suo testo, il messaggio del server prevale', () => {
  assert.equal(esitoInvioEmail({ messaggio: 'Inviata', modalita: 'smtp' }), 'Inviata');
  assert.match(esitoInvioEmail({ modalita: 'mail-app-mac' }), /Mail/);
  assert.match(esitoInvioEmail({ modalita: 'compositore' }), /PDF allegato/);
  assert.match(esitoInvioEmail({ modalita: 'condivisione' }), /condividi/);
  assert.match(esitoInvioEmail({ modalita: 'rivela-e-mailto' }), /file manager/);
});

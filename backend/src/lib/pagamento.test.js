import { test } from 'node:test';
import assert from 'node:assert/strict';
import { costruisciPagamento, normalizzaRate } from './pagamento.js';

const config = {
  fatturazione: { iban: 'it60 x054 2811 1010 0000 0123 456', intestatario: 'D', istitutoFinanziario: '', modalitaDefault: 'MP05', giorniScadenzaDefault: 30 },
  walletBtc: [{ etichetta: 'w', indirizzo: 'bc1qxyz' }],
};

test('default: bonifico con IBAN normalizzato, niente BTC', () => {
  const p = costruisciPagamento(config, { giorniScadenza: '' });
  assert.equal(p.iban, 'IT60X0542811101000000123456');
  assert.equal(p.giorniScadenza, 30);
  assert.equal(p.btcAddress, '');
});

test('modalità BTC o pagamentoBtc: indirizzo primo wallet; override giorni', () => {
  assert.equal(costruisciPagamento(config, { modalitaPagamento: 'BTC', giorniScadenza: 10 }).btcAddress, 'bc1qxyz');
  assert.equal(costruisciPagamento(config, { pagamentoBtc: true }).btcAddress, 'bc1qxyz');
  assert.equal(costruisciPagamento(config, { modalitaPagamento: 'BTC', giorniScadenza: 10 }).giorniScadenza, 10);
});

test('senza IBAN né indirizzo BTC: null', () => {
  assert.equal(costruisciPagamento({ ...config, fatturazione: { ...config.fatturazione, iban: '' } }, {}), null);
});

test('rate: vuote o assenti = pagamento unico', () => {
  assert.equal(normalizzaRate(null, 100, '2026-09-01'), null);
  assert.equal(normalizzaRate([], 100, '2026-09-01'), null);
});

test('rate: ordinate per scadenza, importi a 2 decimali', () => {
  const r = normalizzaRate([{ scadenza: '2026-11-30', importo: '33.34' }, { scadenza: '2026-10-31', importo: 66.66 }], 100, '2026-09-01');
  assert.deepEqual(r, [{ scadenza: '2026-10-31', importo: 66.66 }, { scadenza: '2026-11-30', importo: 33.34 }]);
});

test('rate: casi rifiutati', () => {
  const ok = { scadenza: '2026-10-31', importo: 50 };
  assert.throws(() => normalizzaRate([{ scadenza: '2026-10-31', importo: 100 }], 100, '2026-09-01'), /da 2/);
  assert.throws(() => normalizzaRate(Array.from({ length: 13 }, () => ok), 100, '2026-09-01'), /da 2/);
  assert.throws(() => normalizzaRate([ok, { scadenza: '2026-02-30', importo: 50 }], 100, '2026-09-01'), /data di scadenza/);
  assert.throws(() => normalizzaRate([ok, { scadenza: '2026-08-31', importo: 50 }], 100, '2026-09-01'), /prima della data/);
  assert.throws(() => normalizzaRate([ok, { scadenza: '2026-11-30', importo: 0 }], 50, '2026-09-01'), /maggiore di zero/);
  assert.throws(() => normalizzaRate([ok, ok], 100, '2026-09-01'), /stessa scadenza/);
  assert.throws(() => normalizzaRate([ok, { scadenza: '2026-11-30', importo: 49.99 }], 100, '2026-09-01'), /somma delle rate/);
  assert.throws(() => normalizzaRate('x', 100, '2026-09-01'), /da 2/);
});

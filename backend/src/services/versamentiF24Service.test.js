import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { contributiInpsVersati, accontiImpostaVersati, accontiInpsVersati, accontiInpsAnno, accontiIvcaVersati } from './versamentiF24Service.js';

const versamenti = [
  { id: '1', data: '2026-06-30', tipo: 'Imposta sostitutiva', importo: 500, codice: '1792' },
  { id: '2', data: '2026-06-30', tipo: 'Imposta sostitutiva', importo: 400, codice: '1790' },
  { id: '3', data: '2026-11-30', tipo: 'Imposta sostitutiva', importo: 400, codice: '1791' },
  { id: '4', data: '2026-06-30', tipo: 'INPS', importo: 300 },
  { id: '5', data: '2026-11-30', tipo: 'INPS', importo: 200 },
  { id: '6', data: '2025-06-30', tipo: 'INPS', importo: 100 },
];

describe('contributiInpsVersati', () => {
  it('somma solo tipo INPS nell anno richiesto', () => {
    assert.equal(contributiInpsVersati(versamenti, 2026), 500);
  });
  it('restituisce 0 se nessun INPS nell anno', () => {
    assert.equal(contributiInpsVersati(versamenti, 2024), 0);
  });
  it('non include anni diversi', () => {
    assert.equal(contributiInpsVersati(versamenti, 2025), 100);
  });
});

describe('accontiImpostaVersati', () => {
  it('somma 1790 e 1791 nell anno', () => {
    assert.equal(accontiImpostaVersati(versamenti, 2026), 800);
  });
  it('restituisce null se nessun versamento con codice', () => {
    const senzaCodice = [
      { id: '1', data: '2026-06-30', tipo: 'Imposta sostitutiva', importo: 500 },
    ];
    assert.equal(accontiImpostaVersati(senzaCodice, 2026), null);
  });
  it('restituisce null per anno senza versamenti', () => {
    assert.equal(accontiImpostaVersati(versamenti, 2024), null);
  });
  it('non include il saldo 1792', () => {
    const soloSaldo = [{ id: '1', data: '2026-06-30', tipo: 'Imposta sostitutiva', importo: 500, codice: '1792' }];
    assert.equal(accontiImpostaVersati(soloSaldo, 2026), null);
  });
  it('A5: esclude la quota maggiorazione dal totale acconti', () => {
    const conMaggiorazione = [
      { id: '1', data: '2026-06-30', tipo: 'Imposta sostitutiva', importo: 402, codice: '1790', maggiorazione: 2 },
      { id: '2', data: '2026-11-30', tipo: 'Imposta sostitutiva', importo: 400, codice: '1791' },
    ];
    assert.equal(accontiImpostaVersati(conMaggiorazione, 2026), 800);
  });
  it('A5: maggiorazione assente trattata come zero (retrocompatibile)', () => {
    assert.equal(accontiImpostaVersati(versamenti, 2026), 800);
  });
});

describe('accontiIvcaVersati', () => {
  const v = [
    { data: '2026-06-30', importo: 40, codice: '1728' },
    { data: '2026-11-30', importo: 60, codice: '1729' },
    { data: '2026-06-30', importo: 400, codice: '1790' },
  ];
  it('somma 1728 e 1729 senza toccare 1790', () => assert.equal(accontiIvcaVersati(v, 2026), 100));
  it('null se nessun acconto IVCA', () => assert.equal(accontiIvcaVersati(v, 2025), null));
});

describe('accontiInpsVersati e accontiInpsAnno', () => {
  const inps = (data, importo, extra = {}) => ({ data, tipo: 'INPS', importo, ...extra });
  const primo = inps('2026-06-30', 582.72, { codice: 'PXX', annoRiferimento: 2026 });
  const secondo = inps('2026-11-30', 582.71, { codice: 'PXX', annoRiferimento: 2026 });

  it('0, 1 e 2 acconti registrati', () => {
    assert.equal(accontiInpsVersati([], 2026), null);
    assert.equal(accontiInpsVersati([primo], 2026), 582.72);
    assert.equal(accontiInpsVersati([primo, secondo], 2026), 1165.43);
  });

  it('record vecchi senza anno di riferimento: non usati, la deduzione per cassa li conta ancora', () => {
    const vecchi = [inps('2026-06-30', 300, { codice: 'PXX' }), inps('2026-11-30', 200)];
    assert.equal(accontiInpsVersati(vecchi, 2026), null);
    assert.equal(contributiInpsVersati(vecchi, 2026), 500);
    assert.equal(accontiInpsVersati([...vecchi, primo], 2026), 582.72);
    assert.equal(contributiInpsVersati([...vecchi, primo], 2026), 1082.72);
  });

  it('saldo dell\'anno prima, saldo pagato l\'anno dopo, interessi e imposta: esclusi', () => {
    const esclusi = [
      inps('2026-06-30', 900, { codice: 'PXX', annoRiferimento: 2025 }),
      inps('2027-06-30', 800, { codice: 'PXX', annoRiferimento: 2026 }),
      inps('2026-07-16', 5, { codice: 'DPPI', annoRiferimento: 2026 }),
      { data: '2026-06-30', tipo: 'imposta', importo: 400, codice: '1790', annoRiferimento: 2026 },
    ];
    assert.equal(accontiInpsVersati(esclusi, 2026), null);
  });

  it('rate e gestione ridotta contano (PXXR, P10, P10R, senza causale)', () => {
    const righe = ['PXXR', 'P10', 'P10R', undefined].map((codice) => inps('2026-07-16', 10, { codice, annoRiferimento: 2026 }));
    assert.equal(accontiInpsVersati(righe, 2026), 40);
  });

  it('senza acconti registrati: 80% dell\'INPS dell\'anno prima; l\'avviso dice se la cifra è registrata o stimata', () => {
    const stimati = accontiInpsAnno([], 2026, 1457);
    assert.deepEqual([stimati.importo, stimati.registrati], [1165.6, false]);
    assert.match(stimati.avviso, /stimati.*1\.?165,60 €/);
    const registrati = accontiInpsAnno([primo], 2026, 1457);
    assert.deepEqual([registrati.importo, registrati.registrati], [582.72, true]);
    assert.match(registrati.avviso, /registrati: 582,72 €/);
  });
});

import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { rateizzaScadenza, applicaMaggiorazioneRighe, maxRateConsentite, righeCripto, primaRataDaUnire } from './stimaVersamentiService.js';
import { accontoNonDovuto } from './forfettarioService.js';

const regole = {
  codiciTributo: { interessiRateazione: '1668' },
  causaliInps: {
    ordinaria: 'PXX',
    aliquotaRidotta: 'P10',
    rateazioneOrdinaria: 'PXXR',
    rateazioneRidotta: 'P10R',
    interessi: 'DPPI',
  },
};

const config = { forfettario: { altraCoperturaPrevidenziale: false } };
const configRidotta = { forfettario: { altraCoperturaPrevidenziale: true } };

const scadenzaBase = {
  data: '2026-06-30',
  righe: [
    { sezione: 'erario', codice: '1792', annoRiferimento: 2025, importo: 600, descrizione: 'Saldo imposta' },
    { sezione: 'inps', codice: 'PXX', annoRiferimento: 2025, importo: 300, descrizione: 'Saldo INPS' },
  ],
  totale: 900,
  totaleConMaggiorazione: 903.6,
};

describe('rateizzaScadenza', () => {
  it('n=1 restituisce la scadenza invariata', () => {
    const result = rateizzaScadenza(scadenzaBase, 1, regole, config);
    assert.equal(result.length, 1);
    assert.equal(result[0], scadenzaBase);
  });

  it('n=3 produce 3 rate', () => {
    const result = rateizzaScadenza(scadenzaBase, 3, regole, config);
    assert.equal(result.length, 3);
  });

  it('rate INPS usano causale PXXR (non PXX)', () => {
    const result = rateizzaScadenza(scadenzaBase, 3, regole, config);
    const righeInps = result.flatMap((s) => s.righe.filter((r) => r.sezione === 'inps' && r.codice !== 'DPPI'));
    assert.ok(righeInps.every((r) => r.codice === 'PXXR'), 'atteso PXXR');
  });

  it('rate INPS con aliquota ridotta usano P10R', () => {
    const result = rateizzaScadenza(scadenzaBase, 3, regole, configRidotta);
    const righeInps = result.flatMap((s) => s.righe.filter((r) => r.sezione === 'inps' && r.codice !== 'DPPI'));
    assert.ok(righeInps.every((r) => r.codice === 'P10R'), 'atteso P10R');
  });

  it('interessi INPS su DPPI in riga separata dalla rata 2 in poi', () => {
    // Importo INPS 30.000 per avere interessi > 1,03 €
    const scadenzaGrande = {
      ...scadenzaBase,
      righe: [
        { sezione: 'erario', codice: '1792', annoRiferimento: 2025, importo: 60000, descrizione: 'Saldo imposta' },
        { sezione: 'inps', codice: 'PXX', annoRiferimento: 2025, importo: 30000, descrizione: 'Saldo INPS' },
      ],
    };
    const result = rateizzaScadenza(scadenzaGrande, 3, regole, config);
    const dppi = result.flatMap((s) => s.righe.filter((r) => r.codice === 'DPPI'));
    assert.ok(dppi.length >= 1, 'almeno una riga DPPI attesa');
  });

  it('interessi erario su 1668 in riga separata dalla rata 2 in poi', () => {
    const scadenzaGrande = {
      ...scadenzaBase,
      righe: [
        { sezione: 'erario', codice: '1792', annoRiferimento: 2025, importo: 60000, descrizione: 'Saldo imposta' },
      ],
    };
    const result = rateizzaScadenza(scadenzaGrande, 3, regole, config);
    const interessi1668 = result.flatMap((s) => s.righe.filter((r) => r.codice === '1668'));
    assert.ok(interessi1668.length >= 1, 'almeno una riga 1668 attesa');
  });

  it('campo rateazione nel formato NNRR (es. "0103" = prima di 3)', () => {
    const result = rateizzaScadenza(scadenzaBase, 3, regole, config);
    const prima = result[0].righe.find((r) => r.sezione === 'erario');
    assert.equal(prima.rateazione, '0103');
  });

  it('la somma degli importi delle rate erario = totale originale', () => {
    const result = rateizzaScadenza(scadenzaBase, 3, regole, config);
    const sommEr = result.flatMap((s) => s.righe.filter((r) => r.sezione === 'erario' && r.codice !== '1668')).reduce((t, r) => t + r.importo, 0);
    assert.equal(Number(sommEr.toFixed(2)), 600);
  });

  it('tronca rate oltre 16 dicembre', () => {
    // Data base 1 novembre: con 6 rate arriverebbe a maggio dell'anno dopo
    const scadenzaNov = { ...scadenzaBase, data: '2026-11-01' };
    const result = rateizzaScadenza(scadenzaNov, 6, regole, config);
    assert.ok(result.length < 6, 'devono essere meno di 6 rate');
    assert.ok(result.at(-1).dataNominale <= '2026-12-16', 'ultima rata nominale entro 16/12');
  });

  it('30/6 con 7 rate: tutte e 7 prodotte (nessun timezone bug)', () => {
    // maxRateConsentite('2026-06-30') = 7; rateizzaScadenza deve concordare
    const sc = { ...scadenzaBase, data: '2026-06-30' };
    const result = rateizzaScadenza(sc, 7, regole, config);
    assert.equal(result.length, 7);
    assert.equal(result.at(-1).dataNominale, '2026-12-16');
  });
});

describe('maxRateConsentite (pre-req A9)', () => {
  it('30/6 → massimo 7 rate (30/6, 16/7, …, 16/12)', () => {
    assert.equal(maxRateConsentite(new Date('2026-06-30')), 7);
  });

  it('1/11 → massimo 2 rate (16/11 e 16/12)', () => {
    assert.equal(maxRateConsentite(new Date('2026-11-01')), 2);
  });

  it('16/12 → 1 sola rata (nessuna successiva ≤ 16/12)', () => {
    assert.equal(maxRateConsentite(new Date('2026-12-16')), 1);
  });
});

// Verifica formula interessi A9 sulla tabella AdE (partenza 30/6).
// DM 21/5/2009 art. 5; Istr. Redditi PF 2026 fasc. 1 "Rateazione".
describe('percentualeInteressi A9 — tabella AdE partenza 30/6', () => {
  // Esportiamo rateizzaScadenza con importo grande per estrarre gli interessi
  const scadenzaGrande = {
    data: '2026-06-30',
    righe: [{ sezione: 'erario', codice: '1792', annoRiferimento: 2025, importo: 100000, descrizione: 'Saldo' }],
    totale: 100000,
    totaleConMaggiorazione: 100000,
  };

  // Formula corretta: P2 = round2(4 × gg_comm(30/6, 16/7) / 360) = round2(4×16/360) = 0.18%
  // Pk = P2 + (k-2)×0.33 → P3 = 0.51%, P4 = 0.84%, ...
  it('rata 2 (16/7): interessi = 0.18% di quota', () => {
    const result = rateizzaScadenza(scadenzaGrande, 2, regole, config);
    const quota = Number((100000 / 2).toFixed(2));
    const interessi1668 = result[1].righe.find((r) => r.codice === '1668');
    assert.equal(interessi1668.importo, Number((quota * 0.18 / 100).toFixed(2)));
  });

  it('rata 3 (16/8): interessi = (0.18 + 0.33)% = 0.51% di quota', () => {
    const result = rateizzaScadenza(scadenzaGrande, 3, regole, config);
    const quota = Number((100000 / 3).toFixed(2));
    const interessi1668 = result[2].righe.find((r) => r.codice === '1668');
    assert.equal(interessi1668.importo, Number((quota * 0.51 / 100).toFixed(2)));
  });

  it('rata 4 (16/9): interessi = 0.84% di quota (tabella AdE 30/6)', () => {
    const result = rateizzaScadenza(scadenzaGrande, 4, regole, config);
    const quota = Number((100000 / 4).toFixed(2));
    const interessi1668 = result[3].righe.find((r) => r.codice === '1668');
    assert.equal(interessi1668.importo, Number((quota * 0.84 / 100).toFixed(2)));
  });
});

describe('soglia minima 1,03 € (A10) — rateizzaScadenza', () => {
  it('interessi INPS < 1,03 € non producono riga DPPI', () => {
    // Importo piccolo: interessi su 10 € × 0.18% ≈ 0,02 € → sotto soglia
    const piccola = {
      data: '2026-06-30',
      righe: [{ sezione: 'inps', codice: 'PXX', annoRiferimento: 2025, importo: 10, descrizione: 'Saldo INPS' }],
      totale: 10,
      totaleConMaggiorazione: 10,
    };
    const result = rateizzaScadenza(piccola, 2, regole, config);
    const dppi = result.flatMap((s) => s.righe.filter((r) => r.codice === 'DPPI'));
    assert.equal(dppi.length, 0, 'nessun DPPI sotto soglia minima');
  });

  it('interessi erario < 1,03 € non producono riga 1668', () => {
    const piccola = {
      data: '2026-06-30',
      righe: [{ sezione: 'erario', codice: '1792', annoRiferimento: 2025, importo: 10, descrizione: 'Saldo' }],
      totale: 10,
      totaleConMaggiorazione: 10,
    };
    const result = rateizzaScadenza(piccola, 2, regole, config);
    const r1668 = result.flatMap((s) => s.righe.filter((r) => r.codice === '1668'));
    assert.equal(r1668.length, 0, 'nessuna riga 1668 sotto soglia minima');
  });
});

describe('applicaMaggiorazioneRighe (pre-req A4)', () => {
  const righe = [
    { sezione: 'erario', codice: '1792', annoRiferimento: 2025, importo: 1000, descrizione: 'Saldo' },
    { sezione: 'inps', codice: 'PXX', annoRiferimento: 2025, importo: 500, descrizione: 'Saldo INPS' },
  ];

  it('erario: importo aumenta della maggiorazione, campo maggiorazione aggiunto', () => {
    const result = applicaMaggiorazioneRighe(righe, 0.40);
    const erario = result.find((r) => r.sezione === 'erario' && r.codice === '1792');
    assert.equal(erario.importo, 1004); // 1000 + 0.40%
    assert.equal(erario.maggiorazione, 4);
  });

  it('erario: codice tributo invariato (non riga separata)', () => {
    const result = applicaMaggiorazioneRighe(righe, 0.40);
    const codici = result.filter((r) => r.sezione === 'erario').map((r) => r.codice);
    assert.deepEqual(codici, ['1792']); // nessuna riga extra erario
  });

  it('inps: riga PXX invariata', () => {
    const result = applicaMaggiorazioneRighe(righe, 0.40);
    const pxx = result.find((r) => r.codice === 'PXX');
    assert.equal(pxx.importo, 500); // invariato
  });

  it('inps: riga DPPI aggiunta con importo = 0.40% di 500', () => {
    const result = applicaMaggiorazioneRighe(righe, 0.40);
    const dppi = result.find((r) => r.codice === 'DPPI');
    assert.ok(dppi, 'riga DPPI attesa');
    assert.equal(dppi.importo, 2); // 500 × 0.40% = 2.00
    assert.equal(dppi.sezione, 'inps');
  });

  it('inps: nessun DPPI se maggiorazione < 1,03 € (soglia minima A10)', () => {
    const piccola = [{ sezione: 'inps', codice: 'PXX', annoRiferimento: 2025, importo: 100 }];
    const result = applicaMaggiorazioneRighe(piccola, 0.40);
    // 100 × 0.40% = 0.40 < 1.03 → nessun DPPI
    assert.equal(result.find((r) => r.codice === 'DPPI'), undefined);
  });
});

describe('righeCripto', () => {
  const codici = { plusvalenzeRegDichiarativo: '1715', ivcaSaldo: '1727', ivcaAccontoI: '1728', ivcaAccontoII: '1729' };
  const ivca = (impostaDaVersare, extra = {}) => ({ impostaDaVersare, mancaValoreMercato: false, ...extra });
  const base = { anno: 2026, codici, plusvalenze: { applicabile: true, imposta: 330 } };

  it('plusvalenze: riga 1715 solo a saldo', () => {
    const r = righeCripto({ ...base, ivca: null, accontiVersati: null });
    assert.deepEqual(r.saldo.map((x) => [x.codice, x.annoRiferimento, x.importo]), [['1715', 2026, 330]]);
    assert.equal(r.novembre.length, 0);
  });

  it('IVCA: saldo 1727 meno acconti versati, acconti 1728 (40%) e 1729 (60%) per anno+1', () => {
    const r = righeCripto({ ...base, plusvalenze: null, ivca: ivca(1000), accontiVersati: 300 });
    assert.deepEqual(r.saldo.map((x) => [x.codice, x.annoRiferimento, x.importo]), [['1727', 2026, 700], ['1728', 2027, 400]]);
    assert.deepEqual(r.novembre.map((x) => [x.codice, x.annoRiferimento, x.importo]), [['1729', 2027, 600]]);
  });

  it('rateazione 0101 su 1727 e 1728 (Ris. AdE 10/E 2024), non su 1715 e 1729', () => {
    const r = righeCripto({ ...base, ivca: ivca(1000), accontiVersati: 300 });
    const rate = Object.fromEntries([...r.saldo, ...r.novembre].map((x) => [x.codice, x.rateazione]));
    assert.deepEqual(rate, { 1715: undefined, 1727: '0101', 1728: '0101', 1729: undefined });
  });

  it('acconti non registrati: stima dall\'anno precedente con avviso', () => {
    const r = righeCripto({ ...base, plusvalenze: null, ivca: ivca(1000), ivcaNm1: ivca(400), accontiVersati: null });
    assert.equal(r.saldo[0].importo, 600);
    assert.ok(r.avvisi.some((a) => a.includes('stima')));
  });

  it('acconti > imposta: credito, nessun saldo', () => {
    const r = righeCripto({ ...base, plusvalenze: null, ivca: ivca(20), accontiVersati: 50 });
    assert.equal(r.saldo.some((x) => x.codice === '1727'), false);
    assert.equal(r.crediti[0].importo, 30);
  });

  it('IVCA: anno aperto, acconti stimati o valore al 31/12 mancante non danno mai un credito', () => {
    const conAcconti = { ...base, plusvalenze: null, accontiVersati: 50 };
    assert.deepEqual(righeCripto({ ...conAcconti, ivca: ivca(20), annoChiuso: false }).crediti, []);
    assert.deepEqual(righeCripto({ ...conAcconti, ivca: ivca(0, { mancaValoreMercato: true }) }).crediti, []);
    const stimati = righeCripto({ ...base, plusvalenze: null, ivca: ivca(200), ivcaNm1: ivca(500), accontiVersati: null });
    assert.deepEqual(stimati.crediti, []);
    assert.ok(stimati.avvisi.some((a) => a.includes('300,00 € solo stimati')));
  });

  it('IVCA sotto soglia (impostaDaVersare 0): nessuna riga', () => {
    const r = righeCripto({ ...base, plusvalenze: null, ivca: ivca(0), accontiVersati: null });
    assert.deepEqual([r.saldo, r.novembre, r.crediti], [[], [], []]);
  });

  it('valore 31/12 mancante: avviso', () => {
    const r = righeCripto({ ...base, plusvalenze: null, ivca: ivca(0, { mancaValoreMercato: true }), accontiVersati: null });
    assert.ok(r.avvisi.some((a) => a.includes('31/12/2026')));
  });

  it('senza movimenti cripto: nessuna riga né avviso', () => {
    const r = righeCripto({ ...base, plusvalenze: { applicabile: true, imposta: 0 }, ivca: null, accontiVersati: null });
    assert.deepEqual([r.saldo, r.novembre, r.avvisi], [[], [], []]);
  });
});

describe('soglie degli acconti', () => {
  it('acconto non dovuto solo sotto 52 €, sull\'importo arrotondato all\'euro', () => {
    assert.deepEqual([51.49, 51.5, 52, 103].map((n) => accontoNonDovuto(n, {})), [true, false, false, false]);
  });

  it('unica soluzione se la prima rata, al centesimo, non supera 103 €', () => {
    assert.deepEqual([257.51, 257.52].map((n) => primaRataDaUnire(n, 40, 103)), [true, false]); // 103,00 e 103,01
    assert.deepEqual([206, 206.02].map((n) => primaRataDaUnire(n, 50, 103)), [true, false]);
  });

  const codici = { ivcaSaldo: '1727', ivcaAccontoI: '1728', ivcaAccontoII: '1729' };
  const cripto = (imposta, extra = {}) => righeCripto({ anno: 2026, codici, ivca: { impostaDaVersare: imposta }, accontiVersati: imposta, ...extra });
  const acconti = (r) => [...r.saldo, ...r.novembre].filter((x) => x.codice !== '1727').map((x) => [x.codice, x.importo]);

  it('IVCA 1728/1729: stesse soglie', () => {
    assert.deepEqual(acconti(cripto(51)), []);
    assert.deepEqual(acconti(cripto(100)), [['1729', 100]]);
    assert.deepEqual(acconti(cripto(257)), [['1729', 257]]); // prima rata 102,80
    assert.deepEqual(acconti(cripto(258)), [['1728', 103], ['1729', 155]]); // prima rata 103,20
  });

  it('1727 solo se il saldo a debito, in euro interi, supera 12 €', () => {
    const saldo = (imposta) => cripto(imposta, { accontiVersati: 0 }).saldo.filter((x) => x.codice === '1727').map((x) => x.importo);
    assert.deepEqual([12, 12.01, 13].map(saldo), [[], [], [13]]);
    assert.ok(cripto(12, { accontiVersati: 0 }).avvisi.some((a) => a.includes('non superiore a 12 €')));
  });

  it('acconti stimati dall\'anno prima sotto 52 €: zero', () => {
    const r = cripto(100, { accontiVersati: null, ivcaNm1: { impostaDaVersare: 51 } });
    assert.equal(r.saldo.find((x) => x.codice === '1727').importo, 100);
  });
});

describe('interessi di rateazione dalle regole (sezione rate)', () => {
  const sc = { data: '2026-06-30', righe: [
    { sezione: 'erario', codice: '1792', annoRiferimento: 2025, importo: 60000, descrizione: 'Saldo' },
    { sezione: 'inps', codice: 'PXX', annoRiferimento: 2025, importo: 30000, descrizione: 'Saldo INPS' },
  ] };
  const piano = (rate, n = 7) => rateizzaScadenza(sc, n, { ...regole, ...(rate ? { rate } : {}) }, config);

  it('pacchetto 2026: importi identici alle costanti di legge, per ogni numero di rate', async () => {
    const { rate } = JSON.parse(await readFile(new URL('../data/regole/2026.json', import.meta.url), 'utf-8'));
    for (let n = 2; n <= 7; n++) assert.deepEqual(piano(rate, n), piano(null, n), `${n} rate`);
  });

  it('valori mancanti, non numerici o fuori intervallo: valgono le costanti', () => {
    for (const rate of [{}, { tassoInteresseSecondaRata: 0, incrementoRateSuccessive: -1, giorniBase: 0 },
      { tassoInteresseSecondaRata: 400, incrementoRateSuccessive: 33, giorniBase: 30 },
      { tassoInteresseSecondaRata: '4', incrementoRateSuccessive: null, giorniBase: NaN }]) {
      assert.deepEqual(piano(rate), piano(null), JSON.stringify(rate));
    }
  });

  it('valori validi diversi cambiano solo gli interessi', () => {
    const r = piano({ tassoInteresseSecondaRata: 2, incrementoRateSuccessive: 0.17, giorniBase: 360 }, 3);
    // rata 2: 2 × 16 / 360 = 0,09%; rata 3: 0,09 + 0,17 = 0,26% su 20.000
    assert.deepEqual(r.map((s) => s.righe.find((x) => x.codice === '1668')?.importo), [undefined, 18, 52]);
    assert.deepEqual(r.map((s) => s.righe[0].importo), [20000, 20000, 20000]);
  });
});

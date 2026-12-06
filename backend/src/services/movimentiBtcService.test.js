import { test, beforeEach, after, mock } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, rm } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { setDataDir } from '../lib/jsonStore.js';
import { leggiMovimenti, aggiungiIngresso, aggiungiUscita, eliminaIngresso, eliminaUscita, impostaValoreMercato, dichiaraGiacenza, dataUltimaGiacenza, riepilogoPerAnno, validaIngresso } from './movimentiBtcService.js';
import { anteprimaUscita, lottiConStato, riepilogoAnnuale, riepilogoSuDati, datiDa, lottiFattureBtc } from './lottiBtcService.js';
import { regoleAnno } from './regoleFiscaliService.js';
import { listVersamenti } from './versamentiF24Service.js';

const dirs = [];
beforeEach(async () => {
  const dir = await mkdtemp(path.join(os.tmpdir(), 'movbtc-'));
  dirs.push(dir);
  setDataDir(dir);
});
after(async () => {
  setDataDir(null);
  await Promise.all(dirs.map((d) => rm(d, { recursive: true, force: true })));
});

const ingresso = { tipo: 'acquisto', data: '2099-06-10', satoshi: 10_000_000, costoEur: 800 };
const vendita = { tipo: 'vendita', data: '2099-08-20', satoshi: 3_000_000, ricavoEur: 350 };

test('file mancante: default vuoto', async () => {
  assert.deepEqual(await leggiMovimenti(), { ingressi: [], uscite: [], valoriMercato: {}, fontiValoreMercato: {}, exchangeRiferimento: null });
});

test('CRUD ingresso e uscita, valoriMercato preservato', async () => {
  const { movimento: i } = await aggiungiIngresso(ingresso);
  const { movimento: u } = await aggiungiUscita(vendita);
  assert.match(i.id, /^IN-MAN-/);
  assert.match(u.id, /^OUT-/);
  assert.equal(i.fonte, 'manuale');
  let mov = await leggiMovimenti();
  assert.equal(mov.ingressi.length, 1);
  assert.equal(mov.uscite.length, 1);
  await eliminaIngresso(i.id);
  await eliminaUscita(u.id);
  mov = await leggiMovimenti();
  assert.deepEqual([mov.ingressi, mov.uscite, mov.valoriMercato], [[], [], {}]);
  await assert.rejects(() => eliminaUscita(u.id), /non trovato/);
});

test('validazione ingresso', async () => {
  await assert.rejects(() => aggiungiIngresso({ ...ingresso, tipo: 'x' }), /Tipo/);
  await assert.rejects(() => aggiungiIngresso({ ...ingresso, data: '2099-02-30' }), /Data/);
  await assert.rejects(() => aggiungiIngresso({ ...ingresso, satoshi: 1.5 }), /Satoshi/);
  await assert.rejects(() => aggiungiIngresso({ ...ingresso, satoshi: 0 }), /Satoshi/);
  await assert.rejects(() => aggiungiIngresso({ ...ingresso, txid: 'abc' }), /TXID/);
  await assert.rejects(() => aggiungiIngresso({ ...ingresso, costoEur: -1 }), /Costo/);
  await aggiungiIngresso({ ...ingresso, txid: 'a'.repeat(64) });
});

test('validazione uscita: ricavo per tipo', async () => {
  await assert.rejects(() => aggiungiUscita({ ...vendita, ricavoEur: 0 }), /Ricavo/);
  await assert.rejects(() => aggiungiUscita({ ...vendita, tipo: 'spesa', ricavoEur: undefined }), /Ricavo/);
  await assert.rejects(() => aggiungiUscita({ ...vendita, tipo: 'trasferimento' }), /trasferimento/);
  const { movimento } = await aggiungiUscita({ ...vendita, tipo: 'trasferimento', ricavoEur: undefined });
  assert.equal(movimento.ricavoEur, 0);
  await assert.rejects(() => aggiungiUscita({ ...vendita, feeSatoshi: -1 }), /Fee/);
});

test('avviso solo per anno già chiuso', async () => {
  assert.deepEqual((await aggiungiIngresso(ingresso)).avvisi, []);
  const { avvisi } = await aggiungiIngresso({ ...ingresso, data: '2020-01-01' });
  assert.equal(avvisi.length, 1);
});

test('avviso anno chiuso: anno non calcolato dal registro (prima del 2026) dice che nessuna cifra di quell\'anno cambia', async () => {
  const { avvisi } = await aggiungiUscita({ ...vendita, data: '2024-05-02' });
  assert.equal(avvisi.length, 1);
  assert.match(avvisi[0], /non calcola plusvalenze e IVCA del 2024/);
  assert.match(avvisi[0], /saldo degli anni successivi/);
  assert.doesNotMatch(avvisi[0], /potrebbero cambiare/);
  const { avvisi: suElimina } = await eliminaUscita((await leggiMovimenti()).uscite[0].id);
  assert.match(suElimina[0], /non calcola/);
});

test('avviso anno chiuso: anno con regole cripto mantiene l\'avviso sulle cifre dichiarate', async (t) => {
  t.after(() => mock.timers.reset());
  mock.timers.enable({ apis: ['Date'], now: new Date('2028-03-01T10:00:00Z') });
  const { avvisi } = await aggiungiIngresso({ ...ingresso, data: '2027-04-01' });
  assert.equal(avvisi.length, 1);
  assert.match(avvisi[0], /dichiarazione 2027 è già compilata.*potrebbero cambiare/);
});

test('creatoIl su ogni nuovo ingresso, uscita e giacenza; la giacenza sommata conserva quello originale', async () => {
  const prima = Date.now();
  const { movimento: i } = await aggiungiIngresso(ingresso);
  const { movimento: u } = await aggiungiUscita(vendita);
  const { movimento: g } = await dichiaraGiacenza({ data: '2099-01-01', satoshi: 1000, custodia: 'W' });
  for (const m of [i, u, g]) assert.ok(Date.parse(m.creatoIl) >= prima - 1000, `${m.id} ha creatoIl`);
  const { movimento: g2 } = await dichiaraGiacenza({ data: '2099-02-01', satoshi: 500, custodia: 'w' }, 'somma');
  assert.equal(g2.id, g.id);
  assert.equal(g2.creatoIl, g.creatoIl);
  const salvati = await leggiMovimenti();
  assert.ok([...salvati.ingressi, ...salvati.uscite].every((m) => m.creatoIl));
});

test('idImport e origine opzionali: salvati se presenti, assenti altrimenti; fonte dell\'ingresso invariata', async () => {
  const { movimento: con } = await aggiungiIngresso({ ...ingresso, idImport: 'IMP-F-1', origine: { fonte: 'import-file', formato: 'binance', etichetta: 'buy', riga: 3 } });
  assert.equal(con.idImport, 'IMP-F-1');
  assert.deepEqual(con.origine, { fonte: 'import-file', formato: 'binance', etichetta: 'buy', riga: 3 });
  assert.equal(con.fonte, 'manuale'); // eliminabile dal registro come prima
  const { movimento: senza } = await aggiungiUscita(vendita);
  assert.equal('idImport' in senza, false);
  assert.equal('origine' in senza, false);
});

test('idImport e origine dal corpo delle rotte: chiavi sconosciute scartate, tipi e fonte verificati, testi limitati', async () => {
  const { movimento } = await aggiungiIngresso({ ...ingresso, origine: { fonte: 'import-polling', nomeFile: 'x'.repeat(500), annidato: { a: 'b'.repeat(10_000) } } });
  assert.deepEqual(Object.keys(movimento.origine), ['fonte', 'nomeFile']);
  assert.equal(movimento.origine.nomeFile.length, 200);
  await assert.rejects(() => aggiungiIngresso({ ...ingresso, origine: { fonte: 'inventata' } }), /Fonte non valida/);
  await assert.rejects(() => aggiungiIngresso({ ...ingresso, origine: { etichetta: { a: 1 } } }), /Origine del movimento non valida: etichetta/);
  await assert.rejects(() => aggiungiIngresso({ ...ingresso, origine: { riga: 0 } }), /Origine del movimento non valida: riga/);
  await assert.rejects(() => aggiungiUscita({ ...vendita, origine: ['x'] }), /Origine del movimento non valida/);
  await assert.rejects(() => aggiungiUscita({ ...vendita, idImport: 'x'.repeat(81) }), /Identificativo import non valido/);
  await assert.rejects(() => aggiungiUscita({ ...vendita, idImport: { a: 1 } }), /Identificativo import non valido/);
  const { movimento: vuoto } = await aggiungiIngresso({ ...ingresso, origine: { altro: 1 } });
  assert.equal('origine' in vuoto, false);
});

test('riepilogoSuDati: stessi numeri di riepilogoAnnuale su più anni', async () => {
  await aggiungiIngresso({ tipo: 'acquisto', data: '2024-03-01', satoshi: 4_000_000, costoEur: 1200 });
  await aggiungiIngresso({ tipo: 'ricevuto', data: '2025-06-01', satoshi: 1_000_000, costoEur: 0 });
  await aggiungiUscita({ tipo: 'spesa', data: '2024-09-01', satoshi: 1_000_000, ricavoEur: 400 });
  await aggiungiUscita({ tipo: 'vendita', data: '2026-02-01', satoshi: 2_500_000, ricavoEur: 2000 });
  await aggiungiUscita({ tipo: 'trasferimento', data: '2026-03-01', satoshi: 100_000 });
  await impostaValoreMercato(2025, 90000);
  await impostaValoreMercato(2026, 95000);
  const dati = datiDa(await lottiFattureBtc(), await leggiMovimenti());
  for (const anno of [2024, 2025, 2026]) {
    assert.deepEqual(riepilogoSuDati(dati, anno, await regoleAnno(anno), await listVersamenti(anno)), await riepilogoAnnuale(anno), `anno ${anno}`);
  }
});

test('valore mercato 31/12: salva e valida', async () => {
  assert.deepEqual(await impostaValoreMercato(2026, 95000), { 2026: 95000 });
  assert.equal((await leggiMovimenti()).valoriMercato[2026], 95000);
  await assert.rejects(() => impostaValoreMercato(2026, 0), /Valore/);
  await assert.rejects(() => impostaValoreMercato(26, 100), /Anno/);
});

test('anteprima uscita: LIFO senza salvare', async () => {
  await aggiungiIngresso({ ...ingresso, data: '2026-01-10' });
  const { cessione, avvisi } = await anteprimaUscita({ ...vendita, data: '2026-08-20' });
  assert.equal(cessione.costoEur, 240); // 3M di 10M sat a 800 EUR
  assert.equal(cessione.plusvalenza, 110);
  assert.deepEqual(avvisi, []);
  assert.equal((await leggiMovimenti()).uscite.length, 0);
  const [lotto] = await lottiConStato(2026);
  assert.equal(lotto.stato, 'intatto');
  await assert.rejects(() => anteprimaUscita({ ...vendita, ricavoEur: 0 }), /Ricavo/);
});

test('giacenza: costo assente = 0 con avviso, nessuna scrittura se esiste già senza modalità', async () => {
  const g = { data: '2099-01-01', satoshi: 50_000_000, custodia: 'Ledger' };
  const { movimento, avvisi } = await dichiaraGiacenza(g);
  assert.equal(movimento.tipo, 'saldo-iniziale');
  assert.equal(movimento.costoNonDocumentato, true);
  assert.ok(avvisi.some((a) => /Costo non documentato/.test(a)));
  const doppio = await dichiaraGiacenza({ ...g, custodia: ' ledger ' });
  assert.equal(doppio.esistente.id, movimento.id);
  assert.equal((await leggiMovimenti()).ingressi.length, 1);
});

test('giacenza: somma e sovrascrivi sullo stesso wallet, wallet diverso = giacenza separata', async () => {
  const base = { data: '2099-01-01', satoshi: 10_000_000, costoEur: 100, custodia: 'Ledger' };
  const { movimento: m } = await dichiaraGiacenza(base);
  const somma = await dichiaraGiacenza({ ...base, data: '2099-03-01', satoshi: 5_000_000, costoEur: 70 }, 'somma');
  assert.deepEqual([somma.movimento.id, somma.movimento.satoshi, somma.movimento.costoEur, somma.movimento.data], [m.id, 15_000_000, 170, '2099-03-01']);
  const sovr = await dichiaraGiacenza({ ...base, satoshi: 2_000_000 }, 'sovrascrivi');
  assert.equal(sovr.movimento.satoshi, 2_000_000);
  assert.equal(sovr.movimento.costoNonDocumentato, undefined);
  await dichiaraGiacenza({ ...base, custodia: 'Trezor' });
  assert.equal((await leggiMovimenti()).ingressi.length, 2);
  assert.equal(await dataUltimaGiacenza(), '2099-01-01');
  await assert.rejects(dichiaraGiacenza(base, 'boh'), /Modalità/);
});

test('giacenza: il lotto entra nel saldo', async () => {
  await dichiaraGiacenza({ data: '2099-01-01', satoshi: 10_000_000 });
  const lotti = await lottiConStato(2099);
  assert.equal(lotti.reduce((t, l) => t + l.residui, 0), 10_000_000);
});

test('riepilogoPerAnno: ingressi e uscite per anno, ordinato, date non valide ignorate', () => {
  assert.deepEqual(riepilogoPerAnno([]), []);
  const r = riepilogoPerAnno([
    { data: '2026-01-01', direzione: 'uscita' }, { data: '2024-12-31', direzione: 'ingresso' }, { data: '2024-01-01', direzione: 'ingresso' },
    { data: '2024-05-05', direzione: 'uscita' }, { data: 'boh', direzione: 'ingresso' }, { direzione: 'uscita' },
  ]);
  assert.deepEqual(r, [{ anno: 2024, ingressi: 2, uscite: 1, totale: 3 }, { anno: 2026, ingressi: 0, uscite: 1, totale: 1 }]);
});

test('validaIngresso: stesse regole dell\'inserimento, giacenza compresa', () => {
  assert.doesNotThrow(() => validaIngresso({ tipo: 'acquisto', data: '2026-02-28', satoshi: 1, costoEur: 0 }));
  assert.doesNotThrow(() => validaIngresso({ tipo: 'saldo-iniziale', data: '2026-02-28', satoshi: 1, costoEur: 0 }));
  assert.throws(() => validaIngresso({ tipo: 'vendita', data: '2026-02-28', satoshi: 1, costoEur: 0 }), /Tipo non valido/);
  assert.throws(() => validaIngresso({ tipo: 'acquisto', data: '2026-02-30', satoshi: 1, costoEur: 0 }), /Data non valida/);
  assert.throws(() => validaIngresso({ tipo: 'acquisto', data: '2026-02-28', satoshi: 1.5, costoEur: 0 }), /Satoshi/);
  assert.throws(() => validaIngresso({ tipo: 'acquisto', data: '2026-02-28', satoshi: 1, costoEur: -1 }), /Costo/);
});

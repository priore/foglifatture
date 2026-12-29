import { VERSIONE_CONSENSO_AI } from '../lib/informativaAi.js';
import { test, beforeEach, after } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, rm } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { setDataDir } from '../lib/jsonStore.js';
import {
  parseCsv, parseNumero, aSatoshi, rilevaFormato, parseJsonImport, oscuraCella, promptMapping, importaDaFile,
} from './importFileBtcService.js';
import { leggiProposte, confermaProposta } from './importBtcService.js';
import { leggiMovimenti } from './movimentiBtcService.js';

const dirs = [];
beforeEach(async () => {
  const dir = await mkdtemp(path.join(os.tmpdir(), 'importfilebtc-'));
  dirs.push(dir);
  setDataDir(dir);
});
after(async () => {
  setDataDir(null);
  await Promise.all(dirs.map((d) => rm(d, { recursive: true, force: true })));
});

const TX1 = 'a'.repeat(64);
const TX2 = 'b'.repeat(64);

test('parseCsv: virgolette, virgola nel campo, separatore ; e BOM', () => {
  assert.deepEqual(parseCsv('﻿a,b\n"x,y","he said ""hi"""\n'), [['a', 'b'], ['x,y', 'he said "hi"']]);
  assert.deepEqual(parseCsv('a;b\r\n1;2'), [['a', 'b'], ['1', '2']]);
});

test('parseNumero e aSatoshi', () => {
  assert.equal(parseNumero('1.234,56'), 1234.56);
  assert.equal(parseNumero('0,00100000'), 0.001);
  assert.equal(aSatoshi('-0.001'), -100000);
  assert.equal(aSatoshi('150000', 'auto'), 150000);
  assert.equal(aSatoshi('0.0015', 'auto'), 150000);
  assert.ok(Number.isNaN(aSatoshi('abc')));
});

test('rilevaFormato dall\'intestazione', () => {
  assert.equal(rilevaFormato(['Date (UTC)', 'Label', 'Value', 'Balance', 'Txid']), 'sparrow');
  assert.equal(rilevaFormato(['transaction_hash', 'label', 'confirmations', 'value', 'timestamp']), 'electrum');
  assert.equal(rilevaFormato(['txid', 'refid', 'time', 'type', 'asset', 'amount']), 'kraken');
  assert.equal(rilevaFormato(['Giorno', 'Quantita']), null);
});

test('Sparrow: ingresso e uscita, righe senza data scartate', async () => {
  const csv = `Date (UTC),Label,Value,Balance,Txid
2026-03-15 10:00:00,cliente,500000,500000,${TX1}
2026-04-01 09:00:00,spesa,-200000,300000,${TX2}
,non confermata,100,300100,${'c'.repeat(64)}`;
  const r = await importaDaFile(csv);
  assert.deepEqual([r.formato, r.nuove, r.scartate], ['sparrow', 2, 1]);
  const { proposte } = await leggiProposte();
  const uscita = proposte.find((p) => p.direzione === 'uscita');
  assert.equal(uscita.satoshi, 200000);
  assert.equal(uscita.fonte, 'import-file');
  assert.equal(uscita.txid, TX2);
});

test('virgoletta spaiata: non unisce la riga a quella successiva', async () => {
  const csv = `transaction_hash,label,confirmations,value,timestamp\n${TX1},"nota,10,0.005,2026-03-15 10:00\n${TX2},x",10,0.002,2026-03-16 10:00`;
  assert.equal((await importaDaFile(csv)).nuove, 2, 'la riga successiva resta una riga a sé');
  assert.deepEqual((await leggiProposte()).proposte.map((p) => p.satoshi).sort(), [200000, 500000]);
});

test('reimport dello stesso file: nessuna proposta duplicata', async () => {
  const csv = `transaction_hash,label,confirmations,value,timestamp\n${TX1},,10,0.005,2026-03-15 10:00`;
  assert.equal((await importaDaFile(csv)).nuove, 1);
  const r = await importaDaFile(csv);
  assert.deepEqual([r.nuove, r.duplicate], [0, 1]);
});

test('stesso file importato due volte in parallelo: le nuove riportate sono quelle salvate', async () => {
  const csv = `transaction_hash,label,confirmations,value,timestamp\n${TX1},,10,0.005,2026-03-15 10:00`;
  const esiti = await Promise.all([importaDaFile(csv), importaDaFile(csv)]);
  assert.equal(esiti.reduce((n, e) => n + e.nuove, 0), 1);
  assert.equal(esiti.reduce((n, e) => n + e.duplicate, 0), 1);
  assert.equal((await leggiProposte()).proposte.length, 1);
});

test('Kraken: trade con controvalore EUR, depositi/prelievi ignorati', async () => {
  const csv = `"txid","refid","time","type","subtype","aclass","asset","wallet","amount","fee","balance"
"L1","R1","2026-05-01 10:00:00","trade","","currency","XXBT","spot / main","0.01000000","0","0.01"
"L2","R1","2026-05-01 10:00:00","trade","","currency","ZEUR","spot / main","-800.0000","1.2","0"
"L3","R2","2026-06-01 10:00:00","withdrawal","","currency","XXBT","spot / main","-0.00500000","0.0001","0.005"
"L4","R3","2026-07-01 10:00:00","trade","","currency","XXBT","spot / main","-0.00500000","0","0"
"L5","R3","2026-07-01 10:00:00","trade","","currency","ZEUR","spot / main","450.0000","0.7","450"`;
  const r = await importaDaFile(csv);
  assert.deepEqual([r.formato, r.nuove, r.ignorate], ['kraken', 2, 1]);
  const { proposte } = await leggiProposte();
  const acq = proposte.find((p) => p.direzione === 'ingresso');
  assert.deepEqual([acq.satoshi, acq.valoreEur, acq.tipoSuggerito, acq.txid], [1_000_000, 800, 'acquisto', undefined]);
  // conferma: costo EUR e tipo precompilati dal file
  await confermaProposta(acq.id);
  assert.equal((await leggiMovimenti()).ingressi[0].costoEur, 800);
  const vend = proposte.find((p) => p.direzione === 'uscita');
  await confermaProposta(vend.id);
  const { uscite } = await leggiMovimenti();
  assert.deepEqual([uscite[0].tipo, uscite[0].ricavoEur, uscite[0].fonte], ['vendita', 450, 'import-file']);
});

test('parseJsonImport: lista e oggetto transactions, timestamp unix', () => {
  const r = parseJsonImport(JSON.stringify({ transactions: [{ txid: TX1, timestamp: 1_800_000_000, bc_value: '-0.001' }, { value: '1' }] }));
  assert.equal(r[0].direzione, 'uscita');
  assert.equal(r[0].satoshi, 100000);
  assert.equal(r[1], null);
  assert.throws(() => parseJsonImport('{"a":1}'), /lista di transazioni/);
});

test('formato sconosciuto: richiede autorizzazione, poi propone mapping validato', async () => {
  const csv = 'Giorno,Quantita,Wallet\n2026-03-15,0.5,bc1qsegretissimoindirizzo000000000000\n';
  await assert.rejects(importaDaFile(csv, { config: { ai: {} } }), { codice: 'AUTORIZZAZIONE_RICHIESTA' });
  // Consenso dato a un testo precedente: non vale.
  await assert.rejects(importaDaFile(csv, { config: { ai: { autorizzaDatiFiscali: true } } }), { codice: 'AUTORIZZAZIONE_RICHIESTA' });
  let promptInviato;
  const ai = async (p) => { promptInviato = p; return { testo: 'ok {"colonnaData":0,"colonnaImporto":1,"unita":"btc"}' }; };
  const r = await importaDaFile(csv, { config: { ai: { autorizzaDatiFiscali: true, versioneConsenso: VERSIONE_CONSENSO_AI } }, ai });
  assert.equal(r.richiedeMapping, true);
  assert.equal(r.mappingProposto.colonnaImporto, 1);
  assert.ok(!promptInviato.includes('segretissimo'));
  await assert.rejects(importaDaFile(csv, { conferma: true, ai: async () => ({ testo: '{"colonnaData":9,"colonnaImporto":1,"unita":"btc"}' }) }), /Mapping/);
  assert.equal((await leggiProposte()).proposte.length, 0); // nulla salvato prima della conferma
});

test('mapping confermato dall\'utente: parsing con segno e colonna tipo', async () => {
  const csv = 'Giorno,Quantita,Verso\n2026-03-15,0.5,incoming\n2026-03-20,0.1,sell';
  const r = await importaDaFile(csv, { mapping: { colonnaData: 0, colonnaImporto: 1, unita: 'btc', colonnaTipo: 2 } });
  assert.deepEqual([r.formato, r.nuove], ['mapping', 2]);
  const { proposte } = await leggiProposte();
  assert.deepEqual(proposte.map((p) => [p.direzione, p.satoshi]), [['ingresso', 50_000_000], ['uscita', 10_000_000]]);
});

test('oscuraCella: numeri e date in chiaro, indirizzi/etichette hashati', () => {
  assert.equal(oscuraCella('0.5'), '0.5');
  assert.equal(oscuraCella('2026-03-15 10:00'), '2026-03-15 10:00');
  assert.match(oscuraCella('bc1qxyz'), /^h_[0-9a-f]{10}$/);
  assert.equal(oscuraCella('Mario Rossi'), oscuraCella('Mario Rossi'));
  assert.ok(!promptMapping(['a'], [['Mario Rossi']]).includes('Mario'));
});

test('Binance report fiscale: acquisto, vendita, deposito ignorato, righe non BTC scartate', async () => {
  const csv = `id,datetime_tz_CET,type,label,a,b,sent_amount,sent_currency,sent_value_EUR,c,received_amount,received_currency,received_value_EUR,d,fee_amount,fee_currency,fee_value_EUR
B1,2026-05-01 10:00:00,buy,,,,800,EUR,800,,0.01,BTC,800,,0,BTC,0
B2,2026-06-01 10:00:00,sell,,,,0.005,BTC,450,,450,EUR,450,,0,EUR,0
B3,2026-06-02 10:00:00,deposit,,,,,,,,0.1,BTC,9000,,0,BTC,0
B4,2026-06-03 10:00:00,buy,,,,100,EUR,100,,0.5,ETH,100,,0,EUR,0`;
  const r = await importaDaFile(csv);
  assert.deepEqual([r.formato, r.nuove, r.ignorate, r.scartate], ['binance', 2, 1, 2]);
  const { proposte } = await leggiProposte();
  const acq = proposte.find((p) => p.direzione === 'ingresso');
  assert.deepEqual([acq.satoshi, acq.valoreEur, acq.tipoSuggerito], [1_000_000, 800, 'acquisto']);
  const ven = proposte.find((p) => p.direzione === 'uscita');
  assert.deepEqual([ven.satoshi, ven.valoreEur, ven.tipoSuggerito], [500_000, 450, 'vendita']);
});

test('Coinbase: righe di presentazione prima dell\'intestazione, buy/sell/send', async () => {
  const csv = `Transactions
User,Mario Rossi,id-1
ID,Timestamp,Transaction Type,Asset,Quantity Transacted,Price Currency,Price at Transaction,Subtotal,Total (inclusive of fees and/or spread),Fees and/or Spread,Notes
c1,2026-05-01T10:00:00Z,Buy,BTC,0.01,EUR,80000,800,805,5,
c2,2026-06-01T10:00:00Z,Sell,BTC,-0.005,EUR,90000,450,445,5,
c3,2026-06-02T10:00:00Z,Send,BTC,-0.001,EUR,90000,90,90,0,
c4,2026-06-03T10:00:00Z,Buy,ETH,1,EUR,2000,2000,2000,0,`;
  const r = await importaDaFile(csv);
  assert.deepEqual([r.formato, r.nuove, r.ignorate], ['coinbase', 2, 1]);
  const { proposte } = await leggiProposte();
  assert.deepEqual(proposte.map((p) => [p.direzione, p.satoshi, p.valoreEur]).sort(), [['ingresso', 1_000_000, 805], ['uscita', 500_000, 445]]);
});

test('One Trading: buy/sell su BTC_EUR, staking, deposito ignorato', async () => {
  const csv = `Transaction ID,Time,Type,Instrument,Price,Amount,Fee,Fee Currency,Total
o1,2026-05-01T10:00:00Z,Buy,BTC_EUR,80000,0.01,1,EUR,800
o2,2026-06-01T10:00:00Z,Sell,BTC_EUR,90000,0.005,1,EUR,450
o3,2026-06-02T10:00:00Z,Deposit,BTC,,0.1,0,BTC,0
o4,2026-06-03T10:00:00Z,Staking,BTC,,0.0001,0,BTC,0
o5,2026-06-04T10:00:00Z,Buy,ETH_EUR,2000,1,1,EUR,2000`;
  const r = await importaDaFile(csv);
  assert.deepEqual([r.formato, r.nuove, r.ignorate], ['onetrading', 3, 1]);
  const { proposte } = await leggiProposte();
  assert.equal(proposte.find((p) => p.tipoSuggerito === 'ricevuto').valoreEur, undefined);
});

test('idImport comune a tutte le proposte di un file, diverso per un altro file; origine con formato, nome file, riga ed etichetta', async () => {
  const csv = `id,datetime_tz_CET,type,sent_amount,sent_currency,sent_value_EUR,received_amount,received_currency,received_value_EUR,fee_amount,fee_currency,fee_value_EUR
1,2024-03-01 10:00:00,buy,100,EUR,100,0.001,BTC,100,0,EUR,0
2,2024-04-01 10:00:00,received,,,,0.0005,BTC,40,0,EUR,0
3,2024-05-01 10:00:00,sell,0.0002,BTC,30,30,EUR,30,0,EUR,0`;
  await importaDaFile(csv, { nomeFile: 'binance-2024.csv' });
  const { proposte } = await leggiProposte();
  assert.equal(proposte.length, 3);
  assert.equal(new Set(proposte.map((p) => p.idImport)).size, 1);
  assert.match(proposte[0].idImport, /^IMP-F-/);
  assert.deepEqual(proposte.map((p) => p.origine), [
    { formato: 'binance', nomeFile: 'binance-2024.csv', riga: 1, etichetta: 'buy' },
    { formato: 'binance', nomeFile: 'binance-2024.csv', riga: 2, etichetta: 'received' },
    { formato: 'binance', nomeFile: 'binance-2024.csv', riga: 3, etichetta: 'sell' },
  ]);
  await importaDaFile(`Date (UTC),Label,Value,Balance,Txid\n2026-03-15 10:00:00,x,500000,500000,${TX1}\n`);
  const dopo = (await leggiProposte()).proposte;
  assert.equal(dopo.length, 4);
  assert.notEqual(dopo[3].idImport, dopo[0].idImport);
  assert.deepEqual(dopo[3].origine, { formato: 'sparrow', riga: 1 }); // nessuna colonna tipo: etichetta assente
});

test('confermaProposta porta idImport e origine (con la fonte) sul movimento', async () => {
  const csv = `txid,refid,time,type,subtype,aclass,asset,amount,fee,balance
,R1,2026-02-01 10:00:00,trade,,currency,XXBT,0.002,0,0.002
,R1,2026-02-01 10:00:00,trade,,currency,ZEUR,-150,0,0`;
  await importaDaFile(csv, { nomeFile: 'kraken.csv' });
  const [p] = (await leggiProposte()).proposte;
  await confermaProposta(p.id, { costoEur: 150 });
  const [m] = (await leggiMovimenti()).ingressi;
  assert.equal(m.idImport, p.idImport);
  assert.deepEqual(m.origine, { fonte: 'import-file', formato: 'kraken', nomeFile: 'kraken.csv', riga: 1, etichetta: 'trade' });
});

test('mapping generico: etichetta dalla colonna tipo se indicata', async () => {
  const csv = 'Giorno,Quantita,Verso\n2026-01-05,0.001,deposit\n2026-01-06,0.0005,send\n';
  await importaDaFile(csv, { mapping: { colonnaData: 0, colonnaImporto: 1, unita: 'btc', colonnaTxid: null, colonnaEur: null, colonnaTipo: 2 } });
  const { proposte } = await leggiProposte();
  assert.deepEqual(proposte.map((p) => [p.direzione, p.origine.etichetta, p.origine.formato]), [['ingresso', 'deposit', 'mapping'], ['uscita', 'send', 'mapping']]);
});

const CSV_ANNI = `id,datetime_tz_CET,type,sent_amount,sent_currency,sent_value_EUR,received_amount,received_currency,received_value_EUR,fee_amount,fee_currency,fee_value_EUR
1,2024-03-01 10:00:00,buy,100,EUR,100,0.001,BTC,100,0,EUR,0
2,2024-04-01 10:00:00,received,,,,0.0005,BTC,40,0,EUR,0
3,2026-05-01 10:00:00,sell,0.0002,BTC,30,30,EUR,30,0,EUR,0`;

test('anteprima per anno: conteggi senza scrivere nulla; poi import dei soli anni scelti', async () => {
  const prova = await importaDaFile(CSV_ANNI, { nomeFile: 'a.csv', anteprima: true });
  assert.equal(prova.anteprima, true);
  assert.equal(prova.nuove, 3);
  assert.deepEqual(prova.perAnno, [{ anno: 2024, ingressi: 2, uscite: 0, totale: 2 }, { anno: 2026, ingressi: 0, uscite: 1, totale: 1 }]);
  assert.equal((await leggiProposte()).proposte.length, 0, 'nessuna proposta scritta');
  const solo = await importaDaFile(CSV_ANNI, { nomeFile: 'a.csv', anni: [2024] });
  assert.deepEqual([solo.nuove, solo.fuoriAnni, solo.duplicate], [2, 1, 0]);
  assert.deepEqual((await leggiProposte()).proposte.map((p) => p.data.slice(0, 4)), ['2024', '2024']);
  // Lo stesso file di nuovo: le due già note sono duplicati, quella fuori dagli anni scelti resta fuori.
  const di_nuovo = await importaDaFile(CSV_ANNI, { nomeFile: 'a.csv', anni: [2024, 2026] });
  assert.deepEqual([di_nuovo.nuove, di_nuovo.duplicate], [1, 2]);
  assert.equal((await importaDaFile(CSV_ANNI, { anteprima: true })).nuove, 0, 'tutto già noto');
});

test('anni dell\'import non validi rifiutati prima di leggere il file', async () => {
  for (const anni of [[], ['2024'], [2024.5], 2024, {}]) await assert.rejects(importaDaFile(CSV_ANNI, { anni }), /Anni non validi/);
  assert.equal((await leggiProposte()).proposte.length, 0);
});

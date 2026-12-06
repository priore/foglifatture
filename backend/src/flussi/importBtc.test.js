// Flusso utente: import BTC dalla blockchain (controllo → proposte → conferma/scarta/ripristina).
// Rete finta: i due explorer sono simulati, nessuna chiamata esce dalla macchina.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { creaAmbiente } from './ambiente.js';
import { popolaModello } from './datiModello.js';

let amb;
const fetchReale = globalThis.fetch;
const MIO = 'bc1qmioindirizzo0000000000000000000';
const MITTENTE = 'bc1qmittenteesterno00000000000000000';
const DEST = 'bc1qdestinatarioesterno0000000000000';
// 'a'x64 è il txid del modello (già registrato): le tx finte usano altri caratteri.
const TX = (c) => c.repeat(64);
const BLOCCO = 1_800_000_000;
let txs = []; // tx servite da entrambi i provider
let tip = 110;
let giu = false; // entrambi i provider rispondono 503

const tx = (txid, vin, vout, height = 100) => ({ txid, fee: 500, vin, vout, status: { confirmed: height != null, block_height: height, block_time: BLOCCO } });
const ricezione = (txid, sat, height) => tx(txid, [{ txid: TX('9'), vout: 0, prevout: { scriptpubkey_address: MITTENTE, value: sat + 500 } }], [{ scriptpubkey_address: MIO, value: sat }], height);
const invio = (txid, sat) => tx(txid, [{ txid: TX('8'), vout: 0, prevout: { scriptpubkey_address: MIO, value: sat + 500 } }], [{ scriptpubkey_address: DEST, value: sat }]);

before(async () => {
  amb = await creaAmbiente();
  await popolaModello(amb);
  globalThis.fetch = async (url, init) => {
    const u = String(url);
    if (!/^https:\/\/p[12]\.test\//.test(u)) return fetchReale(url, init);
    if (giu) return new Response('', { status: 503 });
    return u.endsWith('/blocks/tip/height') ? new Response(String(tip)) : Response.json(txs);
  };
  const r = await amb.api('PUT', '/api/config', {
    walletBtc: [{ etichetta: 'w', indirizzo: MIO }],
    importBtc: { abilitato: true, avvisoPrivacyAccettato: true, confermeMinime: 3, urlPrimario: 'https://p1.test/api', urlFallback: 'https://p2.test/api' },
  });
  assert.equal(r.stato, 200, r.testo);
});
after(async () => { globalThis.fetch = fetchReale; await amb.chiudi(); });

const F = '/api/forfettario/btc';
const controlla = () => amb.api('POST', `${F}/import/controlla`);
const proposte = async () => (await amb.api('GET', `${F}/import`)).corpo.proposte;
const azione = (id, a, corpo) => amb.api('POST', `${F}/import/proposte/${id}/${a}`, corpo ?? {});

test('normale: ingresso e uscita proposti con controparte, conferma crea i movimenti', async () => {
  txs = [ricezione(TX('1'), 100_000), invio(TX('2'), 40_000)];
  const r = await controlla();
  assert.equal(r.stato, 200);
  assert.equal(r.corpo.nuove.length, 2, JSON.stringify(r.corpo));
  const elenco = await proposte();
  const ing = elenco.find((p) => p.direzione === 'ingresso');
  const usc = elenco.find((p) => p.direzione === 'uscita');
  assert.equal(ing.controparte, MITTENTE);
  assert.equal(usc.controparte, DEST);
  assert.equal(ing.conferme, 11);
  const prima = (await amb.api('GET', `${F}/movimenti`)).corpo;
  assert.equal((await azione(ing.id, 'conferma', { tipo: 'ricevuto', costoEur: 50 })).stato, 200);
  const dopo = (await amb.api('GET', `${F}/movimenti`)).corpo;
  assert.equal(dopo.ingressi.length, prima.ingressi.length + 1);
  assert.ok((await proposte()).find((p) => p.id === ing.id).stato === 'confermata');
});

test('imprevisto: secondo controllo non duplica, doppia conferma rifiutata', async () => {
  const n = (await proposte()).length;
  const r = await controlla();
  assert.equal(r.corpo.nuove.length, 0);
  assert.equal((await proposte()).length, n);
  const conf = (await proposte()).find((p) => p.stato === 'confermata');
  assert.equal((await azione(conf.id, 'conferma', { tipo: 'ricevuto' })).stato, 400);
});

test('scarta e ripristina; id inesistente rifiutato', async () => {
  const p = (await proposte()).find((x) => x.stato === 'proposta');
  assert.equal((await azione(p.id, 'scarta')).stato, 200);
  assert.equal((await azione(p.id, 'scarta')).stato, 400, 'già scartata');
  assert.equal((await azione(p.id, 'ripristina')).stato, 200);
  assert.equal((await azione('PRP-inesistente', 'conferma')).stato, 400);
});

test('edge: tx con poche conferme non proposta; senza conferme mai confermabile', async () => {
  txs = [ricezione(TX('3'), 5_000, 109), ricezione(TX('4'), 6_000, null)]; // 2 conferme, 0 conferme
  const n = (await proposte()).length;
  assert.equal((await controlla()).corpo.nuove.length, 0);
  assert.equal((await proposte()).length, n);
  tip = 112; // la prima arriva a 4 conferme
  const r = await controlla();
  assert.equal(r.corpo.nuove.length, 1);
  assert.equal(r.corpo.nuove[0].conferme, 4);
});

test('proposta salvata senza controparte: completata dal controllo successivo', async () => {
  const { leggiProposte } = await import('../services/importBtcService.js');
  const { writeJson } = await import('../lib/jsonStore.js');
  txs = [ricezione(TX('3'), 5_000, 109)]; // la tx della proposta deve essere ancora servita dai provider
  const dati = await leggiProposte();
  const p = dati.proposte.find((x) => x.txid === TX('3'));
  assert.equal(p.controparte, MITTENTE);
  delete p.controparte;
  await writeJson('btcImportProposte.json', dati);
  assert.equal((await proposte()).find((x) => x.id === p.id).controparte, undefined);
  await controlla();
  assert.equal((await proposte()).find((x) => x.id === p.id).controparte, MITTENTE);
});

test('imprevisto: provider giù, avviso privacy non accettato, wallet assenti', async () => {
  giu = true;
  txs = [ricezione(TX('5'), 7_000)];
  const r = await controlla();
  assert.equal(r.stato, 200);
  assert.equal(r.corpo.nuove.length, 0);
  assert.ok(r.corpo.errori.length > 0);
  giu = false;
  await amb.api('PUT', '/api/config', { importBtc: { avvisoPrivacyAccettato: false } });
  assert.equal((await controlla()).stato, 400);
  await amb.api('PUT', '/api/config', { importBtc: { avvisoPrivacyAccettato: true }, walletBtc: [] });
  assert.equal((await controlla()).stato, 400);
});

test('indirizzi noti: ricordare la controparte suggerisce il tipo sulle proposte, anche già salvate', async () => {
  await amb.api('PUT', '/api/config', { walletBtc: [{ etichetta: 'w', indirizzo: MIO }] }); // il test precedente l'ha svuotato
  txs = [ricezione(TX('c'), 70_000), invio(TX('d'), 20_000)];
  assert.equal((await controlla()).stato, 200);
  const elenco = await proposte();
  const ing = elenco.find((p) => p.txid === TX('c'));
  const usc = elenco.find((p) => p.txid === TX('d'));
  assert.equal(ing.tipoSuggerito, undefined);

  // input non validi: nessuna modifica
  assert.equal((await amb.api('POST', `${F}/import/indirizzi-noti`, { indirizzo: 'x', categoria: 'exchange' })).stato, 400);
  assert.equal((await amb.api('POST', `${F}/import/indirizzi-noti`, { indirizzo: MITTENTE, categoria: 'boh' })).stato, 400);

  assert.equal((await amb.api('POST', `${F}/import/indirizzi-noti`, { indirizzo: MITTENTE, etichetta: 'Exchange X', categoria: 'exchange' })).stato, 200);
  assert.equal((await amb.api('POST', `${F}/import/indirizzi-noti`, { indirizzo: DEST, categoria: 'mio-wallet' })).stato, 200);
  // ripetuto: sostituisce, non duplica
  await amb.api('POST', `${F}/import/indirizzi-noti`, { indirizzo: MITTENTE, etichetta: 'Exchange X', categoria: 'exchange' });
  assert.equal((await amb.api('GET', '/api/config')).corpo.indirizziNoti.length, 2);

  const dopo = await proposte();
  const ing2 = dopo.find((p) => p.id === ing.id);
  assert.equal(ing2.tipoSuggerito, 'acquisto');
  assert.equal(ing2.controparteNota.etichetta, 'Exchange X');
  assert.equal(dopo.find((p) => p.id === usc.id).tipoSuggerito, 'trasferimento');
});

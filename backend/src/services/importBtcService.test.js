import { test, beforeEach, after } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, rm } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { setDataDir } from '../lib/jsonStore.js';
import {
  paginaTxIndirizzo,
  controllaIndirizzi, controllaOra, filtraTransazioni, leggiProposte,
  confermaProposta, scartaProposta, ripristinaProposta, controllaSeDovuto, salvaProposte, completaControparte,
} from './importBtcService.js';
import { leggiMovimenti, aggiungiIngresso } from './movimentiBtcService.js';

const dirs = [];
beforeEach(async () => {
  const dir = await mkdtemp(path.join(os.tmpdir(), 'importbtc-'));
  dirs.push(dir);
  setDataDir(dir);
});
after(async () => {
  setDataDir(null);
  await Promise.all(dirs.map((d) => rm(d, { recursive: true, force: true })));
});

const MIO = 'bc1qmioindirizzo0000000000000000000';
const ALTRO = 'bc1qaltroindirizzo000000000000000000';
const TX_IN = 'a'.repeat(64);
const TX_OUT = 'b'.repeat(64);
const BLOCCO = 1_800_000_000; // 2027-01-15 UTC

const config = (extra = {}) => ({
  walletBtc: [{ etichetta: 'w', indirizzo: MIO }],
  importBtc: { confermeMinime: 3, urlPrimario: 'https://p1.test/api', urlFallback: 'https://p2.test/api', ...extra },
});

const tx = (txid, vin, vout, { height = 100, fee = 500 } = {}) => ({
  txid, fee, vin, vout, status: { confirmed: height != null, block_height: height, block_time: BLOCCO },
});
const ricezione = (txid, sat, opts) => tx(txid, [{ txid: 'c'.repeat(64), vout: 0, prevout: { scriptpubkey_address: ALTRO, value: sat + 500 } }],
  [{ scriptpubkey_address: MIO, value: sat }], opts);
const invio = (txid, sat, resto) => tx(txid,
  [{ txid: 'd'.repeat(64), vout: 0, prevout: { scriptpubkey_address: MIO, value: sat + resto + 500 } }],
  [{ scriptpubkey_address: ALTRO, value: sat }, { scriptpubkey_address: 'bc1qrestononconfigurato00000000000', value: resto }]);

// fetch finto: mappa URL -> lista tx per host; `giu` = host che rispondono 503.
function finto({ p1 = [], p2 = [], giu = [], tip = 102 } = {}) {
  const chiamate = [];
  const fn = async (url) => {
    chiamate.push(url);
    const host = new URL(url).host;
    if (giu.includes(host)) return { ok: false, status: 503 };
    const txs = host === 'p1.test' ? p1 : p2;
    return url.endsWith('/blocks/tip/height')
      ? { ok: true, text: async () => String(tip) }
      : { ok: true, json: async () => txs };
  };
  fn.chiamate = chiamate;
  return fn;
}
const opts = (fetchFn) => ({ fetchFn, attesaMs: 0 });

test('ingresso visto da entrambi i provider: candidato con conferme e data', async () => {
  const t = ricezione(TX_IN, 100_000);
  const r = await controllaIndirizzi(config(), opts(finto({ p1: [t], p2: [t] })));
  assert.equal(r.candidati.length, 1);
  assert.deepEqual(
    { d: r.candidati[0].direzione, s: r.candidati[0].satoshi, c: r.candidati[0].conferme, u: r.candidati[0].unaFonte, data: r.candidati[0].data },
    { d: 'ingresso', s: 100_000, c: 3, u: false, data: '2027-01-15' },
  );
  assert.equal(r.candidati[0].controparte, ALTRO);
});

test('provider discordanti: tx non proposta', async () => {
  const r = await controllaIndirizzi(config(), opts(finto({ p1: [ricezione(TX_IN, 100_000)], p2: [ricezione(TX_IN, 90_000)] })));
  assert.equal(r.candidati.length, 0);
  assert.deepEqual(r.discordanti, [TX_IN]);
});

test('un provider giù: proposta con unaFonte, errore riportato', async () => {
  const r = await controllaIndirizzi(config(), opts(finto({ p1: [ricezione(TX_IN, 100_000)], giu: ['p2.test'] })));
  assert.equal(r.candidati[0].unaFonte, true);
  assert.equal(r.errori.length, 1);
});

test('uscita: satoshi al netto del resto e della fee, con avviso change', async () => {
  const t = invio(TX_OUT, 40_000, 9_500); // input 50_000 = 40_000 + 9_500 + 500 fee
  const r = await controllaIndirizzi(config(), opts(finto({ p1: [t], p2: [t] })));
  const c = r.candidati[0];
  assert.equal(c.direzione, 'uscita');
  assert.equal(c.satoshi, 50_000 - 500); // inviati - ricevuti(0) - fee: il resto è su indirizzo non configurato
  assert.equal(c.feeSatoshi, 500);
  assert.match(c.avvisi[0], /resto/);
});

test('risposta con schema non valido: provider scartato', async () => {
  const fn = async (url) => (url.endsWith('/height') ? { ok: true, text: async () => '102' } : { ok: true, json: async () => [{ txid: 'x' }] });
  const r = await controllaIndirizzi(config(), opts(fn));
  assert.equal(r.candidati.length, 0);
  assert.equal(r.errori.length, 2);
});

test('errore 5xx ritentato, 4xx no', async () => {
  const f5 = finto({ giu: ['p1.test', 'p2.test'] });
  await controllaIndirizzi(config(), opts(f5));
  assert.equal(f5.chiamate.length, 6); // 2 provider x 3 tentativi sul tip
  const f4 = async () => ({ ok: false, status: 404 });
  let n = 0;
  await controllaIndirizzi(config(), opts(async (...a) => { n++; return f4(...a); }));
  assert.equal(n, 2);
});

test('nessun indirizzo configurato: nessuna chiamata', async () => {
  const f = finto();
  const r = await controllaIndirizzi({ ...config(), walletBtc: [] }, opts(f));
  assert.equal(f.chiamate.length, 0);
  assert.deepEqual(r.candidati, []);
});

test('filtraTransazioni: conferme minime, txid noti, già proposte', () => {
  const c = (txid, conferme) => ({ id: `PRP-${txid}`, txid, conferme });
  const out = filtraTransazioni([c('aa', 2), c('bb', 5), c('cc', 5), c('dd', 5)], {
    confermeMinime: 3, txidNoti: new Set(['bb']), proposteEsistenti: [{ id: 'PRP-cc' }],
  });
  assert.deepEqual(out.map((x) => x.txid), ['dd']);
});

test('controllaOra: salva proposte, non le ripropone, salta txid già registrati', async () => {
  const t = ricezione(TX_IN, 100_000);
  const f = finto({ p1: [t], p2: [t] });
  assert.equal((await controllaOra(config(), opts(f))).nuove.length, 1);
  assert.equal((await controllaOra(config(), opts(f))).nuove.length, 0);
  const { proposte, ultimoControllo } = await leggiProposte();
  assert.equal(proposte.length, 1);
  assert.ok(ultimoControllo);
  await aggiungiIngresso({ tipo: 'acquisto', data: '2027-01-01', satoshi: 1000, costoEur: 1, txid: 'e'.repeat(64) });
  const gia = ricezione('e'.repeat(64), 1000);
  assert.equal((await controllaOra(config(), opts(finto({ p1: [gia], p2: [gia] })))).nuove.length, 0);
});

test('conferma ingresso: crea il movimento; riconferma rifiutata', async () => {
  const t = ricezione(TX_IN, 100_000);
  await controllaOra(config(), opts(finto({ p1: [t], p2: [t] })));
  const [{ id }] = (await leggiProposte()).proposte;
  await confermaProposta(id, { costoEur: 70 });
  const { ingressi } = await leggiMovimenti();
  assert.equal(ingressi[0].txid, TX_IN);
  assert.equal(ingressi[0].costoEur, 70);
  await assert.rejects(() => confermaProposta(id, { costoEur: 70 }), /già confermata/);
});

test('conferma uscita: crea l\'uscita con fee e fonte import-polling', async () => {
  const t = invio(TX_OUT, 40_000, 9_500);
  await controllaOra(config(), opts(finto({ p1: [t], p2: [t] })));
  const [{ id }] = (await leggiProposte()).proposte;
  await confermaProposta(id, { tipo: 'vendita', ricavoEur: 30 });
  const { uscite } = await leggiMovimenti();
  assert.deepEqual([uscite[0].feeSatoshi, uscite[0].fonte, uscite[0].ricavoEur], [500, 'import-polling', 30]);
});

test('polling: un idImport per giro, copiato sul movimento confermato con origine import-polling', async () => {
  const a = ricezione(TX_IN, 100_000);
  await controllaOra(config(), opts(finto({ p1: [a], p2: [a] })));
  const [p] = (await leggiProposte()).proposte;
  assert.match(p.idImport, /^IMP-P-/);
  await confermaProposta(p.id, { costoEur: 70 });
  const [m] = (await leggiMovimenti()).ingressi;
  assert.equal(m.idImport, p.idImport);
  assert.deepEqual(m.origine, { fonte: 'import-polling' });
  assert.ok(m.creatoIl);
});

test('due giri di polling in parallelo: nessuna proposta doppia', async () => {
  const a = ricezione(TX_IN, 100_000);
  await Promise.all([controllaOra(config(), opts(finto({ p1: [a], p2: [a] }))), controllaOra(config(), opts(finto({ p1: [a], p2: [a] })))]);
  assert.equal((await leggiProposte()).proposte.length, 1);
});

test('doppia conferma in parallelo della stessa proposta: un solo movimento, la seconda rifiutata', async () => {
  const a = ricezione(TX_IN, 100_000);
  await controllaOra(config(), opts(finto({ p1: [a], p2: [a] })));
  const [p] = (await leggiProposte()).proposte;
  const esiti = await Promise.allSettled([confermaProposta(p.id, { costoEur: 70 }), confermaProposta(p.id, { costoEur: 70 })]);
  assert.deepEqual(esiti.map((e) => e.status).sort(), ['fulfilled', 'rejected']);
  assert.match(esiti.find((e) => e.status === 'rejected').reason.message, /già confermata/);
  assert.equal((await leggiMovimenti()).ingressi.length, 1);
});

test('scarta e ripristina: scartata non viene riproposta', async () => {
  const t = ricezione(TX_IN, 100_000);
  const f = finto({ p1: [t], p2: [t] });
  await controllaOra(config(), opts(f));
  const [{ id }] = (await leggiProposte()).proposte;
  await scartaProposta(id);
  assert.equal((await controllaOra(config(), opts(f))).nuove.length, 0);
  assert.equal((await leggiProposte()).proposte[0].stato, 'scartata');
  await ripristinaProposta(id);
  assert.equal((await leggiProposte()).proposte[0].stato, 'proposta');
  await assert.rejects(() => ripristinaProposta(id), /già proposta/);
});

test('controllaSeDovuto: non parte se spento, senza avviso privacy o prima dell\'intervallo', async () => {
  const cfg = (importBtc) => async () => ({ walletBtc: [{ etichetta: 'w', indirizzo: MIO }], importBtc });
  assert.equal(await controllaSeDovuto(cfg({ abilitato: false, avvisoPrivacyAccettato: true, intervalloMinuti: 60 })), null);
  assert.equal(await controllaSeDovuto(cfg({ abilitato: true, avvisoPrivacyAccettato: false, intervalloMinuti: 60 })), null);
  await salvaProposte([], { ultimoControllo: new Date().toISOString(), ultimoErrore: null });
  assert.equal(await controllaSeDovuto(cfg({ abilitato: true, avvisoPrivacyAccettato: true, intervalloMinuti: 60 })), null);
});

test('proposta salvata senza controparte: completata dal controllo successivo', async () => {
  const t = ricezione(TX_IN, 100_000);
  const { candidati } = await controllaIndirizzi(config(), opts(finto({ p1: [t], p2: [t] })));
  const { controparte, ...vecchia } = candidati[0];
  await salvaProposte([vecchia]);
  assert.equal((await leggiProposte()).proposte[0].controparte, undefined);
  assert.equal(await completaControparte(candidati), 1);
  assert.equal((await leggiProposte()).proposte[0].controparte, ALTRO);
  assert.equal(await completaControparte(candidati), 0);
});

test('proposta salvata senza orario: completato dal controllo successivo, l\'orario è quello del blocco', async () => {
  const t = ricezione(TX_IN, 100_000);
  const { candidati } = await controllaIndirizzi(config(), opts(finto({ p1: [t], p2: [t] })));
  assert.equal(candidati[0].ora, new Date(t.status.block_time * 1000).toISOString());
  const { ora, ...vecchia } = candidati[0];
  await salvaProposte([vecchia]);
  assert.equal((await leggiProposte()).proposte[0].ora, undefined);
  assert.equal(await completaControparte(candidati), 1);
  assert.equal((await leggiProposte()).proposte[0].ora, candidati[0].ora);
  assert.equal(await completaControparte(candidati), 0);
});

test('paginaTxIndirizzo: prima pagina o pagina dopo un txid, cursore e risposta validati', async () => {
  const tx = { txid: 'a'.repeat(64), fee: 1, status: { confirmed: true, block_height: 1, block_time: 1 }, vin: [], vout: [{ scriptpubkey_address: 'x', value: 5 }] };
  const urls = [];
  const fetchFn = async (url) => { urls.push(url); return { ok: true, status: 200, json: async () => [tx] }; };
  assert.equal((await paginaTxIndirizzo('https://p.test/api', 'ind', null, { fetchFn })).length, 1);
  await paginaTxIndirizzo('https://p.test/api', 'ind', 'b'.repeat(64), { fetchFn });
  assert.deepEqual(urls, ['https://p.test/api/address/ind/txs', `https://p.test/api/address/ind/txs/chain/${'b'.repeat(64)}`]);
  await assert.rejects(paginaTxIndirizzo('https://p.test/api', 'ind', 'non-hex', { fetchFn }), /Cursore non valido/);
  await assert.rejects(paginaTxIndirizzo('https://p.test/api', 'ind', null, { fetchFn: async () => ({ ok: true, status: 200, json: async () => [{ txid: 'x' }] }) }), /non valida/);
});

// Esplora simulato con pagine da 25: indice 0 = la più recente.
function esploraPaginato(n, indirizzo) {
  const hex = (i) => i.toString(16).padStart(16, '0').padEnd(64, 'a');
  const tutte = Array.from({ length: n }, (_, i) => ({
    txid: hex(i + 1), fee: 1, status: { confirmed: true, block_height: 1000 - i, block_time: 1_700_000_000 - i * 600 },
    vin: [{ txid: hex(9000 + i), vout: 0, prevout: { scriptpubkey_address: 'esterno', value: 11_000 } }],
    vout: [{ scriptpubkey_address: indirizzo, value: 10_000 }],
  }));
  const richieste = [];
  const fetchFn = async (url) => {
    richieste.push(url);
    const corpo = url.endsWith('/blocks/tip/height') ? '2000'
      : /\/txs\/chain\/(\w+)$/.test(url) ? tutte.slice(tutte.findIndex((t) => t.txid === url.split('/').pop()) + 1).slice(0, 25)
        : tutte.slice(0, 25);
    return { ok: true, status: 200, text: async () => String(corpo), json: async () => corpo };
  };
  return { tutte, fetchFn, richieste };
}
const configPolling = (indirizzo) => ({ importBtc: { urlPrimario: 'https://p1.test/api', urlFallback: '', confermeMinime: 1 }, walletBtc: [{ indirizzo }] });
const IND = 'bc1qpollingpollingpollingpollingpolling';

test('polling: più di 25 nuove transazioni tra due controlli, si scende fino alla prima già nota', async () => {
  const { tutte, fetchFn, richieste } = esploraPaginato(80, IND);
  const noti = new Set([tutte[40].txid]); // la 41ª è già registrata: le 40 più recenti sono nuove
  const { candidati } = await controllaIndirizzi(configPolling(IND), { fetchFn, noti, maxPagine: 4, attesaMs: 0 });
  assert.equal(richieste.filter((u) => u.includes('/txs')).length, 2, 'due pagine, poi si ferma sulla nota');
  assert.ok(candidati.length >= 40 && candidati.length <= 50);
  assert.ok(tutte.slice(0, 40).every((t) => candidati.some((c) => c.txid === t.txid)));
});

test('polling: senza nulla di registrato resta la sola prima pagina; tetto di pagine rispettato', async () => {
  const a = esploraPaginato(80, IND);
  const vuoto = await controllaIndirizzi(configPolling(IND), { fetchFn: a.fetchFn, noti: new Set(), maxPagine: 4, attesaMs: 0 });
  assert.equal(vuoto.candidati.length, 25);
  const b = esploraPaginato(200, IND);
  const lontana = await controllaIndirizzi(configPolling(IND), { fetchFn: b.fetchFn, noti: new Set(['f'.repeat(64)]), maxPagine: 4, attesaMs: 0 });
  assert.equal(lontana.candidati.length, 100, 'tetto di 4 pagine');
  const avvisi = [];
  await controllaIndirizzi(configPolling(IND), { fetchFn: esploraPaginato(200, IND).fetchFn, noti: new Set(['f'.repeat(64)]), maxPagine: 4, attesaMs: 0, avvisi });
  assert.equal(avvisi.length, 1, 'tetto raggiunto senza una nota: avviso, non silenzio');
});

test('arricchisciProposta: tipo dalla categoria, mai sopra un tipo già presente', async () => {
  const { arricchisciProposta } = await import('./importBtcService.js');
  const noti = [{ indirizzo: 'A', etichetta: 'Ex', categoria: 'exchange' }, { indirizzo: 'W', etichetta: '', categoria: 'mio-wallet' }];
  assert.equal(arricchisciProposta({ direzione: 'ingresso', controparte: 'A' }, noti).tipoSuggerito, 'acquisto');
  assert.equal(arricchisciProposta({ direzione: 'uscita', controparte: 'A' }, noti).tipoSuggerito, 'vendita');
  assert.equal(arricchisciProposta({ direzione: 'ingresso', controparte: 'W' }, noti).tipoSuggerito, undefined);
  assert.equal(arricchisciProposta({ direzione: 'ingresso', controparte: 'A', tipoSuggerito: 'ricevuto' }, noti).tipoSuggerito, 'ricevuto');
  const senza = { direzione: 'ingresso', controparte: 'Z' };
  assert.equal(arricchisciProposta(senza, noti), senza);
});

test('analizzaTx: coinbase = mining; molti destinatari = probabile acquisto; ingresso normale senza stima', async () => {
  const { analizzaTx } = await import('./importBtcService.js');
  const mio = new Set(['M']);
  const out = (n) => [{ scriptpubkey_address: 'M', value: 1000 }, ...Array.from({ length: n }, (_, i) => ({ scriptpubkey_address: `X${i}`, value: 1 }))];
  const da = (vin, n) => analizzaTx({ vin, vout: out(n), fee: 0 }, mio);
  assert.equal(da([{ is_coinbase: true }], 0).tipoEuristico, 'mining');
  const molti = da([{ prevout: { scriptpubkey_address: 'EX', value: 9999 } }], 5);
  assert.equal(molti.tipoEuristico, 'acquisto');
  assert.equal(molti.avvisi.length, 1);
  assert.equal(da([{ prevout: { scriptpubkey_address: 'EX', value: 9999 } }], 4).tipoEuristico, undefined);
}
);

test('risolviEtichetteEsterne: opt-in, solo exchange, cache anche negativa, 429 ferma il giro', async () => {
  const { risolviEtichetteEsterne, leggiEtichetteEsterne, arricchisciProposta } = await import('./importBtcService.js');
  const A = 'bc1qexchangeaddress0000000000000', B = 'bc1qpersonaaddress00000000000000', C = 'bc1qquotafinita00000000000000000';
  const chiamate = [];
  const fetchFn = async (url) => {
    const a = url.split('/').pop();
    chiamate.push(a);
    if (a === C) return new Response('', { status: 429 });
    return Response.json({ entity: a === A ? { name: 'Kraken', category: 'exchange' } : { name: 'x', category: 'individual_address' } });
  };
  const cfg = (on) => ({ importBtc: { etichetteEsterneAbilitate: on, etichetteEsterneAvviso: on }, indirizziNoti: [] });
  assert.equal(await risolviEtichetteEsterne([A], cfg(false), { fetchFn }), 0);
  assert.equal(chiamate.length, 0, 'spento: nessuna chiamata');
  assert.equal(await risolviEtichetteEsterne([A, B, C], cfg(true), { fetchFn, attesaMs: 1 }), 2);
  const cache = await leggiEtichetteEsterne();
  assert.deepEqual(cache[A], { etichetta: 'Kraken', categoria: 'exchange' });
  assert.equal(cache[B].categoria, null);
  assert.equal(C in cache, false, '429: non in cache, si riprova');
  chiamate.length = 0;
  await risolviEtichetteEsterne([A, B], cfg(true), { fetchFn });
  assert.equal(chiamate.length, 0, 'già in cache');
  assert.equal(arricchisciProposta({ direzione: 'ingresso', controparte: A }, [], cache).tipoSuggerito, 'acquisto');
  assert.equal(arricchisciProposta({ direzione: 'ingresso', controparte: B }, [], cache).tipoSuggerito, undefined);
  const mia = [{ indirizzo: A, etichetta: 'Mio', categoria: 'persona' }];
  assert.equal(arricchisciProposta({ direzione: 'ingresso', controparte: A }, mia, cache).tipoSuggerito, 'ricevuto', 'etichetta operatore vince');
});

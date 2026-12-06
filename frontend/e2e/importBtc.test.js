// Simulazione utente: lista «Importa BTC» (stato ricevuto/inviato, indirizzo di provenienza o destinazione),
// scarto e ripristino di una proposta. Le proposte sono scritte direttamente nell'archivio del sandbox.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { avviaUi, pulsante } from './ui.js';
import { writeJson } from '../../backend/src/lib/jsonStore.js';

// Quotazioni dell'exchange simulate (il server di prova non esce mai in rete): la candela risponde al minuto/giorno chiesto.
const fetchReale = globalThis.fetch;
let exchangeGiu = false;
const json = (corpo, status = 200) => new Response(JSON.stringify(corpo), { status, headers: { 'content-type': 'application/json' } });
let ui;
const base = (id, direzione, extra = {}) => ({
  id, txid: id.slice(4).padEnd(64, '0'), direzione, satoshi: 150_000, avvisi: [], data: '2026-03-10', conferme: 12,
  providers: ['https://mempool.space/api', 'https://blockstream.info/api'], unaFonte: false, fonte: 'import-polling',
  stato: 'proposta', creataIl: '2026-03-10T10:00:00.000Z', ...extra,
});
before(async () => {
  globalThis.fetch = async (url, ...resto) => {
    const u = String(url);
    if (!u.includes('api.binance.com')) return fetchReale(url, ...resto);
    return exchangeGiu ? json({}, 500) : json([[Number(new URL(u).searchParams.get('startTime')), '1', '2', '3', '88000.5']]);
  };
  ui = await avviaUi();
  await writeJson('btcImportProposte.json', {
    proposte: [
      base('PRP-1111-ingresso', 'ingresso', { controparte: 'bc1qmittenteesterno00000000000000000' }),
      base('PRP-2222-uscita', 'uscita', { controparte: 'bc1qdestinatarioesterno0000000000000' }),
      base('PRP-3333-ingresso', 'ingresso', { data: '2026-03-11' }), // salvata prima del campo `controparte`
    ],
    ultimoControllo: null, ultimoErrore: null,
  });
});
after(async () => { globalThis.fetch = fetchReale; await ui.chiudi(); });

const inAttesa = (page) => page.locator('.import-btc > .proposte > li');
const stati = async () => (await ui.amb.api('GET', '/api/forfettario/btc/import')).corpo.proposte.map((p) => p.stato);

test('lista: stato ricevuto/inviato e indirizzo accorciato; senza controparte nessuna riga «Da/A»', async () => {
  const { page } = ui;
  await ui.vai('/bitcoin');
  const righe = inAttesa(page);
  assert.equal(await righe.count(), 3);
  const [ing, usc, vecchia] = await righe.allInnerTexts();
  assert.match(ing, /ricevuto/);
  assert.match(ing, /Da: bc1qmitten….{10}/);
  assert.match(usc, /inviato/);
  assert.match(usc, /A: bc1qdestin….{10}/);
  assert.match(vecchia, /ricevuto/);
  assert.doesNotMatch(vecchia, /Da: |A: /);
  assert.doesNotMatch(ing + usc + vecchia, /ingresso|uscita/);
  ui.verificaNessunErrore();
});

test('scarta: la proposta sparisce dalla lista e risulta scartata; doppio clic non genera errori', async () => {
  const { page } = ui;
  await ui.vai('/bitcoin');
  await inAttesa(page).first().getByRole('button', { name: 'Scarta' }).dblclick();
  await page.waitForTimeout(700);
  assert.deepEqual(await stati(), ['scartata', 'proposta', 'proposta']);
  assert.equal(await inAttesa(page).count(), 2);
  ui.verificaNessunErrore();
});

test('ripristina: la proposta scartata torna in lista', async () => {
  const { page } = ui;
  await ui.vai('/bitcoin');
  await page.locator('.import-btc .scartate summary').click();
  await page.locator('.import-btc .scartate').getByRole('button', { name: 'Ripristina' }).click();
  await page.waitForTimeout(700);
  assert.deepEqual(await stati(), ['proposta', 'proposta', 'proposta']);
  assert.equal(await inAttesa(page).count(), 3);
  ui.verificaNessunErrore();
});

test('indirizzo noto: etichetta in lista e tipo «Acquisto» preselezionato nella conferma', async () => {
  const { page } = ui;
  const r = await ui.amb.api('POST', '/api/forfettario/btc/import/indirizzi-noti', { indirizzo: 'bc1qmittenteesterno00000000000000000', etichetta: 'Exchange X', categoria: 'exchange' });
  assert.equal(r.stato, 200, r.testo);
  await ui.vai('/bitcoin');
  const riga = inAttesa(page).first();
  assert.match(await riga.innerText(), /Da: bc1qmitten….{10} · Exchange X/);
  await riga.getByRole('button', { name: 'Conferma…' }).click();
  await page.waitForTimeout(400);
  assert.match(await page.locator('[id^="c-tipo-"]').first().innerText(), /Acquisto/);
  assert.equal(await page.locator('[id^="c-ric-"]').count(), 0, 'indirizzo già noto: niente «Ricorda»');
  ui.verificaNessunErrore();
});

test('conferma: indirizzo mascherato e controvalore stimato dall\'exchange, modificabile; con exchange giù campo vuoto e avviso', async () => {
  const { page } = ui;
  await ui.vai('/bitcoin');
  await inAttesa(page).nth(1).getByRole('button', { name: 'Conferma…' }).click();
  await page.waitForTimeout(600);
  const popup = page.locator('.cal-box').last();
  assert.match(await popup.innerText(), /Inviato a\s*bc1qdestin….{10}/);
  assert.match(await popup.innerText(), /Valore stimato: Binance, chiusura UTC 10\/03\/2026/);
  assert.equal(await page.locator('[id^="c-eur-"]').first().inputValue(), '132,00'); // 0,0015 BTC × 88000,5
  await page.locator('[id^="c-eur-"]').first().fill('140,00');
  assert.equal(await page.locator('[id^="c-eur-"]').first().inputValue(), '140,00');
  await page.keyboard.press('Escape');
  exchangeGiu = true; // altro giorno (11/03): il prezzo del 10/03 è già in cache nel server
  await inAttesa(page).nth(2).getByRole('button', { name: 'Conferma…' }).click();
  await page.waitForTimeout(600);
  assert.match(await page.locator('.cal-box').last().innerText(), /Valore non recuperato automaticamente/);
  assert.equal(await page.locator('[id^="c-eur-"]').first().inputValue(), '');
  await page.keyboard.press('Escape');
  exchangeGiu = false;
  ui.verificaNessunErrore();
});

test('registro: toccando una riga si apre il dettaglio del movimento; Esc lo chiude', async () => {
  const { page } = ui;
  const r = await ui.amb.api('POST', '/api/forfettario/btc/movimenti/ingresso', { tipo: 'acquisto', data: '2026-03-01', satoshi: 250_000, costoEur: 150, custodia: 'Wallet prova', note: 'nota di prova' });
  assert.equal(r.stato, 201, r.testo);
  await ui.vai('/bitcoin');
  const riga = page.locator('tr.riga-cliccabile', { hasText: '0.00250000' }).first();
  await riga.click();
  await page.waitForTimeout(300);
  const dett = page.locator('.cal-box').last();
  const testo = await dett.innerText();
  assert.match(testo, /Ingresso BTC/);
  assert.match(testo, /\+0\.00250000 BTC/);
  assert.match(testo, /Wallet prova/);
  assert.match(testo, /nota di prova/);
  await page.keyboard.press('Escape');
  await page.waitForTimeout(200);
  assert.equal(await page.locator('.det-scheda').count(), 0);
  ui.verificaNessunErrore();
});

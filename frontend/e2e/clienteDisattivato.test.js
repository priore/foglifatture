// Simulazione utente: le fatture di un cliente disattivato si aprono da Fatture, senza crearne di nuove.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { avviaUi } from './ui.js';
import { CLI, ANNO } from '../../backend/src/flussi/datiModello.js';

let ui;
before(async () => {
  ui = await avviaUi();
  const config = (await ui.amb.api('GET', '/api/config')).corpo;
  config.clienti.find((c) => c.id === CLI.it).attivo = false;
  assert.equal((await ui.amb.api('PUT', '/api/config', config)).stato, 200);
});
after(async () => { await ui.chiudi(); });

test('fattura esistente aperta e marcata; su un mese senza fattura «Genera» è bloccato con il motivo', async () => {
  const { page } = ui;
  await ui.vai(`/fattura?anno=${ANNO}&mese=2&cliente=${CLI.it}`);
  await page.locator('.cliente-switcher').getByText('(disattivato)').waitFor();
  assert.notEqual(await page.evaluate(() => localStorage.getItem('clienteAttivoId')), CLI.it);
  await ui.vai(`/fattura?anno=${ANNO + 1}&mese=6&cliente=${CLI.it}`);
  await page.getByRole('button', { name: /Emetti/ }).first().click();
  await page.getByText('Cliente disattivato: non si creano fatture nuove.').waitFor();
  assert.equal(await page.getByRole('button', { name: /Genera/ }).first().isDisabled(), true);
  ui.verificaNessunErrore();
});

test('dal disattivato, «Fatture» senza indirizzo torna al cliente di lavoro; con tutti disattivati i documenti restano apribili', async () => {
  const { page } = ui;
  await ui.vai(`/fattura?anno=${ANNO}&mese=2&cliente=${CLI.it}`);
  const selettore = page.locator('.cliente-switcher');
  await selettore.getByText('(disattivato)').waitFor();
  await page.locator('a[href="/fattura"]').first().click();
  await selettore.getByText('(disattivato)').waitFor({ state: 'detached' });

  const originale = (await ui.amb.api('GET', '/api/config')).corpo;
  const tutti = structuredClone(originale);
  for (const c of tutti.clienti) c.attivo = false;
  // L'API impedisce di restare senza clienti attivi: lo stato si simula nella risposta.
  await page.route('**/api/config', (route) => (route.request().method() === 'GET' ? route.fulfill({ json: tutti }) : route.continue()));
  await ui.vai('/fattura');
  await selettore.getByText('(disattivato)').waitFor();
  await page.unroute('**/api/config');
  ui.verificaNessunErrore();
});

test('con l’elenco documenti illeggibile la pagina resta usabile e il disattivato si apre', async () => {
  const { page } = ui;
  await page.route('**/api/invoice/elenco', (route) => route.fulfill({ status: 503, json: { errore: 'file illeggibile' } }));
  await ui.vai(`/fattura?anno=${ANNO}&mese=2&cliente=${CLI.it}`);
  await page.locator('.cliente-switcher').getByText('(disattivato)').waitFor();
  await page.getByRole('tab', { name: /Emetti/ }).waitFor(); // il documento è caricato, non solo il selettore
  assert.equal(await page.getByText('file illeggibile').count(), 0);
  await page.unroute('**/api/invoice/elenco');
  ui.verificaNessunErrore();
});

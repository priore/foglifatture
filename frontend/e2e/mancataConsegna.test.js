// Simulazione utente: mancata consegna SDI (MC). Lo SDI ha accettato il file ma non l'ha recapitato: la fattura è emessa.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { avviaUi } from './ui.js';
import { simulaEsitoSdi, CLI, ANNO } from '../../backend/src/flussi/datiModello.js';

let ui;
before(async () => { ui = await avviaUi(); await simulaEsitoSdi(ui.amb, ANNO, 1, CLI.rivalsa, 'MCMCM', 'MC'); });
after(async () => { await ui.chiudi(); });

test('Cronologia PEC: la mancata consegna è «Emessa, non recapitata», non da risolvere', async () => {
  const { page } = ui;
  await ui.vai('/pec-cronologia');
  const scheda = page.locator('article', { hasText: 'progr. MCMCM' });
  await scheda.waitFor({ state: 'visible' });
  await scheda.getByText('Emessa, non recapitata').first().waitFor();
  assert.equal(await page.locator('article', { hasText: 'progr. MCMCM' }).getByText('Scartata').count(), 0);
  assert.equal(await page.locator('h2.cp-titolo:has-text("Da risolvere") + .cp-lista article', { hasText: 'progr. MCMCM' }).count(), 0, 'la mancata consegna non finisce in «Da risolvere»');
  ui.verificaNessunErrore();
});

test('Fattura: la riga «Stato SDI:» spiega che non è stata recapitata ma è emessa', async () => {
  const { page } = ui;
  await ui.vai(`/fattura?anno=${ANNO}&mese=1&cliente=${CLI.rivalsa}`);
  await page.getByText('Non recapitata al destinatario', { exact: false }).first().waitFor();
  ui.verificaNessunErrore();
});

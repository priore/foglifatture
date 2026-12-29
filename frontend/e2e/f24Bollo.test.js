// Simulazione utente: bollo trimestrale segnato come pagato e annullato dalla pagina F24, a gennaio 2027.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import path from 'node:path';
import { avviaUi, popup } from './ui.js';

let ui;
before(async () => { ui = await avviaUi(); });
after(async () => { await ui.chiudi(); });

const card = (page) => page.locator('.card', { has: page.getByRole('heading', { name: 'Bollo trimestrale' }) });
const conferma = (page, nome) => popup(page).getByRole('button', { name: nome }).click();

// SCHERMATE=<cartella>: salva la card a tre larghezze, chiara e scura.
async function fotografa(nome) {
  if (!process.env.SCHERMATE) return;
  const { page } = ui;
  for (const larghezza of [390, 1024, 1440]) {
    for (const tema of ['light', 'dark']) {
      await page.setViewportSize({ width: larghezza, height: 900 });
      await page.evaluate((t) => { document.documentElement.dataset.theme = t; }, tema);
      await page.emulateMedia({ colorScheme: tema });
      await card(page).screenshot({ path: path.join(process.env.SCHERMATE, `${nome}-${larghezza}-${tema}.png`) });
    }
  }
  await page.setViewportSize({ width: 1280, height: 900 });
}

test('bollo: segna come pagato per trimestre, F24 disattivato quando non resta nulla, annulla', async () => {
  const { page } = ui;
  await page.clock.setFixedTime(new Date('2027-01-05T10:00:00Z'));
  await ui.vai('/versamenti-f24'); // si apre sul 2026
  const bollo = card(page);
  const segna = (t) => bollo.getByRole('button', { name: `Segna come pagato il ${t} trimestre 2026` });
  const annulla = (t) => bollo.getByRole('button', { name: `Annulla il pagamento del ${t} trimestre 2026` });
  const scarica = bollo.getByRole('button', { name: 'Scarica F24' });
  await segna('I').waitFor();
  await bollo.getByText('cod. 2521').waitFor();
  await bollo.getByText('cod. 2522').waitFor();
  assert.equal(await annulla('I').isDisabled(), true);
  await fotografa('da-versare');

  await segna('I').click();
  await conferma(page, 'Segna pagato');
  await bollo.getByText(/^Pagato: .*, segnato il/).waitFor();
  assert.equal(await segna('I').isDisabled(), true);
  assert.equal(await scarica.isDisabled(), false, 'resta il II trimestre');
  await segna('II').click();
  await conferma(page, 'Segna pagato');
  await bollo.getByText('Tutto pagato: nessun F24 da scaricare.').waitFor();
  assert.equal(await scarica.isDisabled(), true);
  await fotografa('pagato');

  await annulla('I').click();
  await conferma(page, 'Annulla pagato');
  await segna('I').and(page.locator(':enabled')).waitFor();
  assert.equal(await scarica.isDisabled(), false);
  const salvati = (await ui.amb.api('GET', '/api/forfettario/bollo/2026')).corpo.trimestri.map((q) => [q.trimestre, Boolean(q.pagatoIl)]);
  assert.deepEqual(salvati, [[1, false], [2, true]]);
  // Anno senza bollo: il messaggio riporta l'anno scelto.
  await page.locator('.page-head .select-field').click();
  await popup(page).getByRole('option', { name: '2024', exact: true }).click();
  await conferma(page, 'OK');
  await bollo.getByText("Nessun bollo da versare nell'anno 2024.").waitFor();
  ui.verificaNessunErrore();
});

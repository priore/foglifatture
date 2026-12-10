// Impaginazione: nomi interi nel menu, schede di larghezza stabile, selettore del mese su una riga, campi dentro le card.
import test from 'node:test';
import assert from 'node:assert/strict';
import { avviaUi } from './ui.js';

let ui;
test.before(async () => { ui = await avviaUi({ viewport: { width: 820, height: 900 } }); });
test.after(async () => { await ui?.chiudi(); });

test('menu: la voce col contatore mostra il nome intero', async () => {
  await ui.vai('/dashboard');
  const voce = ui.page.locator('.nav a:has(.nav-badge) .nav-txt');
  await voce.waitFor();
  const taglio = await voce.evaluate((e) => e.scrollWidth - e.clientWidth);
  assert.ok(taglio <= 0, `nome tagliato di ${taglio}px`);
  ui.verificaNessunErrore();
});

test('Fornitore: la larghezza di una scheda non cambia quando la si sceglie', async () => {
  await ui.vai('/impostazioni?passo=Fornitore');
  const fiscale = ui.page.getByRole('tab', { name: 'Fiscale' });
  const prima = (await fiscale.boundingBox()).width;
  await fiscale.click();
  assert.equal(await fiscale.getAttribute('aria-selected'), 'true');
  assert.equal((await fiscale.boundingBox()).width, prima);
  ui.verificaNessunErrore();
});

test('Importa storico: i tre pulsanti del mese stanno su una riga', async () => {
  await ui.vai('/importa-storico');
  const pulsanti = ui.page.locator('.selettore-mese > .btn');
  await pulsanti.first().waitFor();
  const alti = await pulsanti.evaluateAll((l) => l.map((e) => Math.round(e.getBoundingClientRect().top)));
  assert.equal(alti.length, 3);
  assert.equal(new Set(alti).size, 1, `righe diverse: ${alti}`);
  ui.verificaNessunErrore();
});

test('Clienti: nome su una riga e campi dentro la loro card', async () => {
  await ui.vai('/clienti');
  const nome = ui.page.locator('h3.titolo-cliente', { hasText: 'Cliente Italia' });
  await nome.waitFor();
  const alto = await nome.evaluate((e) => e.getBoundingClientRect().height / parseFloat(getComputedStyle(e).fontSize));
  assert.ok(alto < 2, `nome del cliente spezzato: alto ${alto} volte il carattere`);
  // La prima scheda è già aperta.
  await ui.page.locator('.sub-cards input:visible').first().waitFor();
  const fuori = await ui.page.evaluate(() => [...document.querySelectorAll('.sub-cards input')]
    .filter((i) => i.offsetParent && i.getBoundingClientRect().right > i.closest('.card').getBoundingClientRect().right + 1).length);
  assert.equal(fuori, 0, 'campi che escono dalla card');
  ui.verificaNessunErrore();
});

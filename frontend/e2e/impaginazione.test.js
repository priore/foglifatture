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

test('aiuto «?» vicino al bordo destro: il riquadro resta nello schermo', async () => {
  const { page } = ui;
  await page.setViewportSize({ width: 390, height: 844 });
  await ui.vai('/impostazioni?passo=PEC');
  const aiuto = page.locator('.aiuto-termine').filter({ visible: true }).first();
  await aiuto.evaluate((e) => Object.assign(e.style, { position: 'fixed', top: '200px', right: '4px', zIndex: 999 }));
  await aiuto.locator('button').click();
  const riquadro = aiuto.getByRole('tooltip');
  await riquadro.waitFor();
  const { sinistra, destra, schermo } = await riquadro.evaluate((e) => {
    const r = e.getBoundingClientRect();
    return { sinistra: r.left, destra: r.right, schermo: document.documentElement.clientWidth };
  });
  assert.ok(sinistra >= 0 && destra <= schermo, `riquadro fuori dallo schermo: ${sinistra}-${destra} su ${schermo}`);
  ui.verificaNessunErrore();
});

test('aiuto «?» in una tabella scorrevole: il riquadro non è tagliato, segue lo scorrimento e si chiude con Esc', async () => {
  const { page } = ui;
  await page.setViewportSize({ width: 1024, height: 900 });
  await ui.vai('/bitcoin');
  const tabella = page.locator('.lista-scroll', { has: page.locator('.aiuto-termine') });
  const aiuto = tabella.locator('.aiuto-termine').first();
  await aiuto.scrollIntoViewIfNeeded();
  await aiuto.locator('button').focus();
  const riquadro = aiuto.getByRole('tooltip');
  await riquadro.waitFor();
  // Il punto in basso del riquadro deve essere il riquadro stesso, non ciò che la tabella lascia vedere sotto.
  const intero = () => riquadro.evaluate((e) => {
    const r = e.getBoundingClientRect();
    return r.top >= 0 && r.bottom <= document.documentElement.clientHeight && e.contains(document.elementFromPoint(r.left + r.width / 2, r.bottom - 4));
  });
  assert.ok(await intero(), 'riquadro tagliato');
  await page.mouse.wheel(0, 60);
  await page.waitForTimeout(300);
  assert.ok(await intero(), 'riquadro tagliato dopo lo scorrimento');
  await page.keyboard.press('Escape');
  await riquadro.waitFor({ state: 'hidden' });
  // Clic fuori.
  await aiuto.locator('button').click();
  await riquadro.waitFor();
  await page.locator('.page-head h1').click();
  await riquadro.waitFor({ state: 'hidden' });
  ui.verificaNessunErrore();
});

test('popup del codice GitHub: titolo leggibile con tema chiaro e scuro', async () => {
  const { page } = ui;
  await page.route('**/api/oauth-config', (route) => route.fulfill({ json: { aiProviderDisabilitati: [] } }));
  await page.route('**/api/oauth-config/ai-router-login', (route) => route.fulfill({ json: { messaggio: 'Codice: ABCD-1234' } }));
  await page.route('**/api/mcp/stato', (route) => route.fulfill({ json: { abilitato: false, token: '' } }));
  for (const colorScheme of ['light', 'dark']) {
    await page.emulateMedia({ colorScheme });
    await ui.vai('/impostazioni?passo=AI&sub=copilot');
    await page.getByRole('button', { name: 'Accedi con GitHub' }).click();
    const titolo = page.getByRole('heading', { name: 'Codice di autorizzazione GitHub' });
    await titolo.waitFor();
    const contrasto = await titolo.evaluate((t) => {
      const luce = (colore) => colore.match(/[\d.]+/g).slice(0, 3).map((v) => v / 255)
        .map((c) => (c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4))
        .reduce((somma, c, i) => somma + c * [0.2126, 0.7152, 0.0722][i], 0);
      const [a, b] = [luce(getComputedStyle(t).color), luce(getComputedStyle(t.closest('.otp-modal')).backgroundColor)];
      return (Math.max(a, b) + 0.05) / (Math.min(a, b) + 0.05);
    });
    assert.ok(contrasto >= 4.5, `${colorScheme}: contrasto ${contrasto.toFixed(1)}`);
  }
  await page.emulateMedia({ colorScheme: null });
  ui.verificaNessunErrore();
});

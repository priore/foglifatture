// Simulazione utente: termini tecnici nell'aiuto «?» e prova PEC con i valori del modulo.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { avviaUi } from './ui.js';

let ui;
before(async () => { ui = await avviaUi(); });
after(async () => { await ui.chiudi(); });

test('PEC: server e porte in «Impostazioni avanzate»; la prova usa i valori del modulo', async () => {
  const { page } = ui;
  await ui.vai('/impostazioni?passo=PEC');
  await page.getByText('Impostazioni avanzate (server e porte)').first().waitFor();
  let corpo = null;
  await page.route('**/api/pec/prova', async (route) => {
    corpo = route.request().postDataJSON();
    await route.fulfill({ json: { ok: true, passi: [{ id: 'SMTP', etichetta: 'Invio', ok: true }] } });
  });
  await page.getByPlaceholder('smtps.pec-provider.it').fill('smtp.example.com');
  await page.getByRole('button', { name: 'Prova connessione' }).click();
  await page.getByText(/✓ Invio/).waitFor();
  assert.equal(corpo.pec.smtpHost, 'smtp.example.com', 'host del modulo, non ancora salvato');
  ui.verificaNessunErrore();
});

test('«?»: il termine tecnico resta nell\'aiuto e si apre al tocco', async () => {
  const { page } = ui;
  await ui.vai('/impostazioni?passo=Fornitore&sub=Fiscale');
  const aiuto = page.getByRole('button', { name: /Che cos'è: ATECO/ });
  await aiuto.waitFor();
  assert.equal(await page.getByRole('tooltip').filter({ hasText: 'coefficiente di redditività' }).isVisible(), false);
  await aiuto.click();
  await page.getByRole('tooltip').filter({ hasText: 'coefficiente di redditività' }).waitFor({ state: 'visible' });
  await page.keyboard.press('Escape');
  await page.getByRole('tooltip').filter({ hasText: 'coefficiente di redditività' }).waitFor({ state: 'hidden' });
  await aiuto.click();
  await page.getByRole('tooltip').filter({ hasText: 'coefficiente di redditività' }).waitFor({ state: 'visible' });
  await page.mouse.click(5, 5);
  await page.getByRole('tooltip').filter({ hasText: 'coefficiente di redditività' }).waitFor({ state: 'hidden' });
  ui.verificaNessunErrore();
});

test('soglia annua: con le regole dell\'anno il campo è disabilitato, spiega il motivo e non tocca il valore salvato', async () => {
  const conRegole = await avviaUi({ extra: ['regoleFiscali'] });
  try {
    const { page, amb } = conRegole;
    const config = (await amb.api('GET', '/api/config')).corpo;
    await amb.api('PUT', '/api/config', { ...config, forfettario: { ...config.forfettario, sogliaAnnua: 60000 } });
    await conRegole.vai('/impostazioni?passo=Fornitore&sub=Fiscale');
    const campo = page.getByLabel('Soglia fatturato annuo (€)');
    await page.locator('#soglia-annua-nota').waitFor();
    assert.equal(await campo.isDisabled(), true);
    assert.equal(await campo.inputValue(), '85000');
    assert.match(await page.locator('#soglia-annua-nota').innerText(), /regole fiscali.*Limite personale di sicurezza/s);
    await page.getByRole('button', { name: 'Salva', exact: true }).click();
    await page.waitForTimeout(500);
    assert.equal((await amb.api('GET', '/api/config')).corpo.forfettario.sogliaAnnua, 60000);
    conRegole.verificaNessunErrore();
  } finally { await conRegole.chiudi(); }
});

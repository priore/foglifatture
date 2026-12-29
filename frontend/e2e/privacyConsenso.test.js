// Simulazione utente: informativa privacy (servizi AI, dati inviati) e consenso AI da rinnovare quando cambia il testo.
import test from 'node:test';
import assert from 'node:assert/strict';
import { avviaUi } from './ui.js';
import { PROVIDER_AI, consensoAiValido } from '../../backend/src/lib/informativaAi.js';

let ui;
test.before(async () => { ui = await avviaUi({ extra: ['chat'] }); });
test.after(async () => { await ui?.chiudi(); });

test('Privacy: elenco dei servizi AI della cascata, dati inviati, altri servizi e indirizzi autorizzati', async () => {
  await ui.vai('/privacy');
  const testo = await ui.page.locator('.card', { hasText: '4. Comunicazione a terzi' }).innerText();
  for (const p of PROVIDER_AI) assert.ok(testo.includes(p.nome), `manca ${p.nome}`);
  assert.match(testo, /Modello locale \(Ollama o LM Studio\): i dati vanno a un programma sul computer o sul server indicato nelle impostazioni\./);
  assert.match(testo, /nome del cliente/);
  assert.match(testo, /Groq possono trattare i dati anche fuori dall'Unione europea, per esempio negli Stati Uniti/);
  assert.match(testo, /solo i nomi delle colonne/);
  assert.match(testo, /Banca d'Italia/);
  assert.match(await ui.page.locator('.card', { hasText: '6. Sicurezza' }).innerText(), /indirizzi email autorizzati/);
  ui.verificaNessunErrore();
});

test('Impostazioni AI: il consenso dato al testo precedente si chiede di nuovo', async () => {
  const { page, amb } = ui;
  // Rotte non montate nel sandbox: risposte minime.
  await page.route('**/api/mcp/stato', (route) => route.fulfill({ json: { abilitato: false, token: '' } }));
  await page.route('**/api/oauth-config', (route) => route.fulfill({ json: { aiProviderDisabilitati: [] } }));
  await ui.vai('/impostazioni?passo=AI');
  const casella = page.locator('#autorizza-dati-fiscali-ai');
  await casella.waitFor();
  assert.equal(await casella.isChecked(), false);
  await page.getByText('una sola per tutti e tre gli usi; senza la spunta, l\'app chiede il consenso ogni volta').waitFor();
  // Archivio di una versione precedente: il flag c'è, la versione del testo no.
  await page.route('**/api/config', async (route) => {
    if (route.request().method() !== 'GET') return route.fallback();
    const corpo = await (await route.fetch()).json();
    return route.fulfill({ json: { ...corpo, ai: { autorizzaDatiFiscali: true } } });
  });
  await ui.vai('/impostazioni?passo=AI');
  await page.getByText('Il testo del consenso è cambiato').waitFor();
  assert.equal(await casella.isChecked(), false);
  await page.unroute('**/api/config');
  const salvataggio = page.waitForResponse((r) => r.request().method() === 'PUT' && r.url().endsWith('/api/config'));
  await page.locator('label[for=autorizza-dati-fiscali-ai]').click();
  await salvataggio;
  assert.equal((await amb.api('GET', '/api/config')).corpo.ai.versioneConsenso.length > 0, true);
  await ui.vai('/impostazioni?passo=AI');
  await casella.waitFor();
  assert.equal(await casella.isChecked(), true);
  assert.equal(await page.getByText('Il testo del consenso è cambiato').count(), 0);
  ui.verificaNessunErrore();
});

test('«Sì, sempre» in chat e nel suggerimento crediti F24 salva un consenso valido', async () => {
  const { page, amb } = ui;
  await page.unrouteAll({ behavior: 'wait' });
  const spegni = () => amb.api('PUT', '/api/config', { ai: { autorizzaDatiFiscali: false } });
  const valido = async () => consensoAiValido((await amb.api('GET', '/api/config')).corpo);
  const salvato = () => page.waitForResponse((r) => {
    try { return r.request().postDataJSON()?.ricorda === true; } catch { return false; } // corpo non JSON
  });
  // L'AI è disattivata nei test: la richiesta fallisce dopo aver registrato il consenso.
  await spegni();
  assert.equal(await valido(), false);
  await ui.vai('/dashboard');
  await page.locator('#apri-assistente-ai').click();
  await page.getByLabel('Domanda all\'assistente').fill('Fatture da incassare?');
  await page.getByRole('button', { name: 'Invia', exact: true }).click();
  let risposta = salvato();
  await page.getByRole('button', { name: 'Sì, sempre' }).click();
  await risposta;
  assert.equal(await valido(), true, 'chat');

  await spegni();
  await amb.api('POST', '/api/forfettario/crediti', { sezione: 'erario', codice: '9997', annoRiferimento: 2025, importo: 1 });
  await ui.vai('/versamenti-f24');
  await page.getByRole('button', { name: 'Suggerisci ordine con AI' }).click();
  risposta = salvato();
  await page.getByRole('alertdialog', { name: 'Inviare i dati all\'AI?' }).getByRole('button', { name: 'Sì, sempre' }).click();
  await risposta;
  assert.equal(await valido(), true, 'crediti F24');
});

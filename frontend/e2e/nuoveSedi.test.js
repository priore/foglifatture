// Simulazione utente: Regole fiscali in Impostazioni, assistente AI in pannello laterale, Importa dati e Backup nel menu.
import { test, before, beforeEach, after } from 'node:test';
import assert from 'node:assert/strict';
import { avviaUi } from './ui.js';

let ui;
before(async () => { ui = await avviaUi(); });
beforeEach(async () => {
  await ui.page.goto(ui.base + '/dashboard');
  await ui.page.evaluate(() => localStorage.clear());
});
after(async () => { await ui.chiudi(); });

test('dashboard: senza tab; una tab salvata dalla vecchia versione è ignorata', async () => {
  const { page } = ui;
  await ui.vai('/dashboard');
  await page.getByRole('heading', { name: 'Da fare', exact: true }).waitFor();
  assert.equal(await page.locator('.tab-toggle').count(), 0);
  for (const salvata of ['Bitcoin', 'F24', 'AI', 'Regole fiscali']) {
    await page.evaluate((v) => {
      localStorage.setItem('dashboardTabAttivo', v);
      localStorage.setItem('dashboardOrdineCardBtc', '["btc-rate"]');
      localStorage.setItem('dashboardOrdineCardF24', 'non è JSON');
    }, salvata);
    await ui.vai('/dashboard');
    await page.getByRole('heading', { name: 'Da fare', exact: true }).waitFor();
    assert.equal(new URL(page.url()).pathname, '/dashboard', `tab salvata ${salvata}`);
    assert.equal(await page.locator('h1').innerText(), 'Dashboard forfettario', `tab salvata ${salvata}`);
  }
  ui.verificaNessunErrore();
});

test('vecchio link /dashboard?tab=regole: porta a Impostazioni → Regole fiscali, passo che salva da sé', async () => {
  const { page } = ui;
  await ui.vai('/dashboard?tab=regole');
  await page.waitForURL((u) => u.pathname === '/impostazioni' && u.searchParams.get('passo') === 'Regole fiscali');
  await page.getByRole('heading', { name: /^Regole fiscali/ }).first().waitFor();
  assert.equal(await page.getByRole('button', { name: 'Salva', exact: true }).count(), 0, 'passo autosalvante: nessun Salva');
  await page.locator('.nav-sub .router-link-active', { hasText: 'Regole fiscali' }).waitFor();
  ui.verificaNessunErrore();
});

test('assistente AI: voce di menu, pannello da qualsiasi pagina, vecchio link ?tab=ai lo apre', async () => {
  const { page } = ui;
  await ui.vai('/clienti');
  const pannello = page.getByRole('complementary', { name: 'Assistente AI' });
  assert.equal(await pannello.isVisible(), false);
  await page.getByRole('button', { name: "Apri l'assistente AI" }).click();
  await pannello.waitFor({ state: 'visible' });
  assert.equal(await page.evaluate(() => document.activeElement?.getAttribute('aria-label')), "Chiudi l'assistente AI", 'il focus passa al pannello');
  await page.keyboard.press('Escape');
  await pannello.waitFor({ state: 'hidden' });
  assert.equal(await page.evaluate(() => document.activeElement?.id), 'apri-assistente-ai', 'il focus torna al menu');
  await page.getByRole('button', { name: "Apri l'assistente AI" }).click();
  await page.getByRole('button', { name: "Chiudi l'assistente AI" }).click();
  await pannello.waitFor({ state: 'hidden' });
  await ui.vai('/dashboard?tab=ai');
  await pannello.waitFor({ state: 'visible' });
  assert.equal(new URL(page.url()).searchParams.has('tab'), false, 'il parametro tab viene tolto');
  assert.equal(new URL(page.url()).pathname, '/dashboard');
  // già sulla dashboard: il vecchio link in-app apre comunque il pannello (navigazione duplicata)
  await page.keyboard.press('Escape');
  await pannello.waitFor({ state: 'hidden' });
  await page.evaluate(() => { history.pushState({}, '', '/dashboard?tab=ai'); dispatchEvent(new PopStateEvent('popstate', { state: {} })); });
  await pannello.waitFor({ state: 'visible' });
  ui.verificaNessunErrore();
});

test('menu: «Importa dati» e «Backup e ripristino» sono voci proprie sotto Impostazioni', async () => {
  const { page } = ui;
  await ui.vai('/impostazioni');
  const sub = page.locator('.nav-sub');
  await sub.getByText('Importa dati', { exact: true }).click();
  await page.waitForURL((u) => u.pathname === '/importa-storico' && u.searchParams.get('passo') === '0');
  await page.getByText('Timesheet da Excel').first().waitFor();
  assert.equal((await sub.locator('.router-link-active').allInnerTexts()).join('|').trim(), 'Importa dati');
  await sub.getByText('Backup e ripristino', { exact: true }).click();
  await page.waitForURL((u) => u.pathname === '/importa-storico' && u.searchParams.get('passo') === '3');
  await page.getByRole('heading', { name: /Esporta backup|Backup/ }).first().waitFor();
  assert.equal((await sub.locator('.router-link-active').allInnerTexts()).join('|').trim(), 'Backup e ripristino');
  // vecchi indirizzi ancora validi
  await ui.vai('/importa-storico?passo=4');
  await page.getByText('Ripristina backup').first().waitFor();
  ui.verificaNessunErrore();
});

test('pannello AI sotto la ricerca: ⌘K / Ctrl+K si apre sopra e resta in primo piano', async () => {
  const { page } = ui;
  await ui.vai('/dashboard');
  await page.getByRole('button', { name: "Apri l'assistente AI" }).click();
  await page.getByRole('complementary', { name: 'Assistente AI' }).waitFor({ state: 'visible' });
  await page.keyboard.press(process.platform === 'darwin' ? 'Meta+k' : 'Control+k');
  await page.getByRole('dialog', { name: 'Cerca' }).waitFor();
  const sopra = await page.evaluate(() => { const r = document.querySelector('[aria-label="Cerca nell\'app"]').getBoundingClientRect(); const e = document.elementFromPoint(r.x + 5, r.y + 5); return e?.closest('.ricerca-globale') !== null; });
  assert.equal(sopra, true, 'la ricerca sta sopra il pannello');
  await page.keyboard.press('Escape');
  await page.getByRole('dialog', { name: 'Cerca' }).waitFor({ state: 'hidden' });
  assert.equal(await page.getByRole('complementary', { name: 'Assistente AI' }).isVisible(), true, 'Esc chiude solo la ricerca');
  ui.verificaNessunErrore();
});

test('indirizzi di sempre: ogni ?tab=, ogni percorso diretto e ogni ?passo=<Nome> apre la schermata giusta', async (t) => {
  const { page } = ui;
  const titolo = (testo) => page.locator('.main h1').filter({ hasText: testo }).first().waitFor();
  for (const [percorso, arrivo, testo] of [
    ['/dashboard?tab=dashboard', '/dashboard', /Dashboard/],
    ['/dashboard?tab=bitcoin', '/bitcoin', /Bitcoin/],
    ['/dashboard?tab=f24', '/versamenti-f24', /F24/],
    ['/dashboard?tab=regole', '/impostazioni', /Impostazioni/],
    ['/dashboard?tab=ai', '/dashboard', /Dashboard/],
    ['/clienti', '/clienti', /Clienti/],
    ['/pec-cronologia', '/pec-cronologia', /Cronologia/],
    ['/impostazioni/pec-cronologia', '/pec-cronologia', /Cronologia/],
    ['/importa-storico', '/importa-storico', /Importa/],
    ['/impostazioni', '/impostazioni', /Impostazioni/],
    ['/privacy', '/privacy', /Privacy/],
    ['/versamenti-f24', '/versamenti-f24', /F24/],
    ['/bitcoin', '/bitcoin', /Bitcoin/],
  ]) {
    await ui.vai(percorso);
    await page.waitForURL((u) => u.pathname === arrivo);
    await titolo(testo);
    ui.verificaNessunErrore();
  }
  t.after(() => page.unroute('**/api/oauth-config**'));
  // Impostazioni AI: rotta non montata nella sandbox, risposta minima come quella vera senza chiavi salvate.
  await page.route('**/api/oauth-config**', (route) => route.fulfill({ json: route.request().url().endsWith('/ai-router-stato') ? { agy: { installato: false, autenticato: false }, copilot: { installato: false, autenticato: false }, locale: { attivo: false, modelli: [], urlCustom: '', errore: '' } } : { geminiApiKeyImpostata: false, llmLocaleUrl: '', autenticazioneAttiva: false } }));
  for (const passo of ['Fornitore', 'PEC', 'Percorso dati', 'Backup Automatico', 'Promemoria', 'Login', 'AI', 'Regole fiscali']) {
    await ui.vai(`/impostazioni?passo=${encodeURIComponent(passo)}&sub=inesistente`);
    // Un nome non riconosciuto ricadrebbe in silenzio sul primo passo: si controlla il titolo del passo.
    await page.locator('.card-passo > .card-head h2').filter({ hasText: new RegExp(`^${passo}$`) }).waitFor();
    ui.verificaNessunErrore();
  }
});

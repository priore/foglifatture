// Simulazione utente: card «Per iniziare» in dashboard, coerente con i dati del modello, con link ai passi e «Nascondi».
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import path from 'node:path';
import { avviaUi } from './ui.js';

let ui;
before(async () => { ui = await avviaUi(); });
after(async () => { await ui.chiudi(); });

const scheda = (page) => page.locator('.card', { has: page.getByRole('heading', { name: 'Per iniziare', exact: true }) });

test('«Per iniziare»: mostra i passi non fatti dell\'API, con il conteggio', async () => {
  const { page } = ui;
  const dati = (await ui.amb.api('GET', '/api/forfettario/per-iniziare')).corpo;
  assert.ok(dati.completati < dati.totale, 'il modello lascia almeno un passo da fare');
  // La sandbox è un desktop: il passo backup c'è (sui dispositivi senza backup la card lo toglie).
  await ui.vai('/dashboard');
  const card = scheda(page);
  await card.waitFor({ state: 'visible' });
  await card.getByText(`${dati.completati} di ${dati.totale}`).waitFor();
  for (const p of dati.passi) {
    await card.getByText(p.titolo, { exact: true }).waitFor();
    const riga = card.getByLabel(`${p.titolo}: ${p.fatto ? 'fatto' : 'da fare'}`);
    await riga.waitFor();
    // Il pulsante c'è sempre: attivo (link) se da fare, disabilitato («Fatto») se già fatto.
    if (p.fatto) assert.ok(await riga.getByRole('button', { name: `${p.azione}: ${p.titolo} (già fatto)`, exact: true }).isDisabled(), `${p.id}: pulsante disabilitato`);
    else assert.ok(await riga.getByRole('link', { name: `${p.azione}: ${p.titolo}` }).isVisible(), `${p.id}: pulsante attivo`);
  }
  ui.verificaNessunErrore();
});

test('«Per iniziare»: i pulsanti dei passi hanno stessa larghezza e stesso colore del testo', async () => {
  const { page } = ui;
  await ui.vai('/dashboard');
  const card = scheda(page);
  await card.waitFor({ state: 'visible' });
  // Link («Configura») e pulsanti («Fatto») dello stesso tipo devono apparire identici.
  const stili = await card.locator('.per-iniziare-azioni .btn-ok').evaluateAll((els) => els.map((e) => ({ tag: e.tagName, larghezza: e.getBoundingClientRect().width, colore: getComputedStyle(e).color })));
  assert.deepEqual([...new Set(stili.map((s) => s.tag))].sort(), ['A', 'BUTTON']);
  assert.equal(new Set(stili.map((s) => s.larghezza)).size, 1, 'stessa larghezza');
  assert.equal(new Set(stili.map((s) => s.colore)).size, 1, 'stesso colore del testo');
  ui.verificaNessunErrore();
});

test('«Per iniziare»: il pulsante di un passo apre il passo giusto delle Impostazioni', async () => {
  const { page } = ui;
  const dati = (await ui.amb.api('GET', '/api/forfettario/per-iniziare')).corpo;
  const passo = dati.passi.find((p) => !p.fatto && p.percorso.startsWith('/impostazioni'));
  assert.ok(passo, 'un passo di Impostazioni da fare nel modello');
  await ui.vai('/dashboard');
  await scheda(page).getByRole('link', { name: `${passo.azione}: ${passo.titolo}` }).click();
  await page.waitForURL(/\/impostazioni\?passo=/);
  await page.getByRole('heading', { name: decodeURIComponent(new URL(passo.percorso, 'http://x').searchParams.get('passo')), exact: true }).waitFor();
  ui.verificaNessunErrore();
});

test('«Per iniziare»: «Nascondi» chiude la card e la scelta resta dopo il ricaricamento', async () => {
  const { page } = ui;
  await ui.vai('/dashboard');
  const card = scheda(page);
  await card.waitFor({ state: 'visible' });
  await card.getByRole('button', { name: 'Nascondi' }).click();
  await card.waitFor({ state: 'detached' });
  await page.reload();
  await page.getByRole('heading', { name: 'Da fare', exact: true }).waitFor(); // la dashboard è caricata
  assert.equal(await scheda(page).count(), 0);
  ui.verificaNessunErrore();
});

test('«Per iniziare»: se il caricamento fallisce compare l\'errore con «Riprova»', async () => {
  const { page } = ui;
  await page.evaluate(() => localStorage.removeItem('perIniziareNascosto'));
  let falli = true;
  await page.route('**/api/forfettario/per-iniziare', (route) => (falli ? route.fulfill({ status: 500, contentType: 'application/json', body: '{"errore":"prova"}' }) : route.continue()));
  try {
    await ui.vai('/dashboard');
    const card = scheda(page);
    await card.getByText('Non riesco a controllare i passi di avvio').waitFor();
    falli = false;
    await card.getByRole('button', { name: 'Riprova' }).click();
    await card.getByText('Il primo cliente', { exact: true }).waitFor();
    assert.equal(await card.getByText('Non riesco a controllare').count(), 0);
    // Gli unici errori di console ammessi sono il 500 voluto sull'endpoint.
    ui.errori.splice(0, ui.errori.length, ...ui.errori.filter((e) => !/status of 500/.test(e)));
    ui.verificaNessunErrore();
  } finally {
    await page.unroute('**/api/forfettario/per-iniziare');
  }
});

test('«Per iniziare»: a lavoro finito la card non compare più', async () => {
  const { page } = ui;
  await page.evaluate(() => localStorage.removeItem('perIniziareNascosto'));
  const cfg = (await ui.amb.api('GET', '/api/config')).corpo;
  const originale = { fornitore: cfg.fornitore, pec: cfg.pec, backup: cfg.backup };
  try {
    await ui.amb.api('PUT', '/api/config', {
      fornitore: { ...cfg.fornitore, denominazione: 'Studio Esempio', partitaIva: '01234567890', regimeFiscale: 'RF19' },
      pec: { ...cfg.pec, smtpHost: 'smtp.example.com', casellaMittente: 'studio@example.com', passwordMittente: 'segreta' },
      backup: { ...cfg.backup, abilitato: true, percorsoDestinazione: cfg.backup.percorsoDestinazione || path.join(ui.amb.radice, 'bk-prova') },
    });
    const dati = (await ui.amb.api('GET', '/api/forfettario/per-iniziare')).corpo;
    assert.equal(dati.completati, dati.totale, 'tutti i passi fatti');
    await ui.vai('/dashboard');
    await page.getByRole('heading', { name: 'Da fare', exact: true }).waitFor();
    assert.equal(await scheda(page).count(), 0);
    ui.verificaNessunErrore();
  } finally {
    await ui.amb.api('PUT', '/api/config', originale);
  }
});

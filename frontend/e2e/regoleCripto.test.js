// Simulazione utente: Impostazioni → Regole fiscali sulle rotte vere: card «Cripto-attività» con fonte ed
// estratto archiviato, conferma delle regole. Controllo fonti e AI sono bloccati dal browser (vedi ui.js).
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { avviaUi } from './ui.js';
import { guardiaRete } from '../../backend/src/flussi/guardie.js';

let ui, anno, guardia;
// I due test sono tappe dello stesso percorso: il secondo conferma ciò che il primo ha solo letto.
before(async () => {
  guardia = guardiaRete(); // anche il server in-process resta senza rete
  ui = await avviaUi({ extra: ['regoleFiscali'] });
  anno = (await ui.amb.api('GET', '/api/regole-fiscali')).corpo[0].anno; // la pagina apre l'anno più recente
});
after(async () => {
  await ui?.chiudi();
  guardia.ripristina();
  assert.deepEqual(guardia.violazioni, []);
});

const apri = () => ui.vai('/impostazioni?passo=Regole%20fiscali');

test('regole fiscali: l\'aliquota cripto ha fonte ed estratto come le altre regole', async () => {
  const { page } = ui;
  await apri();
  // La pagina apre il 2027 (provvisorio, lo dice); le fonti del 2026 si leggono scegliendo l'anno.
  await page.locator('.notifica-warn', { hasText: 'Regole 2027 provvisorie' }).or(page.getByText('⚠ da confermare')).first().waitFor();
  await page.getByRole('button', { name: '2026', exact: true }).click();
  await page.getByRole('heading', { name: 'Anno 2026' }).waitFor();
  const card = page.locator('.card-sezione', { hasText: 'Cripto-attività' });
  const voce = card.locator('.valore-item', { hasText: 'Aliquota plusvalenze (%)' });
  await voce.getByText('33', { exact: true }).waitFor();
  assert.match(await voce.locator('a.valore-fonte').innerText(), /L\. 207\/2024 art\. 1 c\. 24/);
  for (const etichetta of ['Metodo di costo', 'Imposta sul valore cripto (%)', 'Codice plusvalenze']) {
    await card.locator('.valore-item', { hasText: etichetta }).locator('.valore-fonte').waitFor();
  }
  await voce.getByRole('button', { name: 'Mostra estratto testo normativo' }).click();
  await page.getByText(/aliquota del 33 per cento/).first().waitFor();
  await page.locator('.fonte-popup').getByRole('button', { name: 'Chiudi', exact: true }).click();
  await page.locator('.fonte-popup').waitFor({ state: 'detached' });
  ui.verificaNessunErrore();
});

test('regole fiscali: conferma dell\'anno, popup e stato che resta dopo il ricaricamento', async () => {
  const { page } = ui;
  await apri();
  await page.getByText('⚠ da confermare').waitFor();
  await page.getByRole('button', { name: `Conferma regole ${anno}` }).click();
  const avviso = page.locator('.ai-popup', { hasText: `Regole ${anno} confermate` });
  await avviso.getByRole('button', { name: 'OK', exact: true }).click();
  await avviso.waitFor({ state: 'detached' });
  await apri();
  await page.getByText(`✓ Regole ${anno} attive e aggiornate`).waitFor();
  assert.equal((await ui.amb.api('GET', `/api/regole-fiscali/${anno}`)).corpo.aggiornate, true);
  ui.verificaNessunErrore();
});

test('regole fiscali: i campi che nessun calcolo legge sono marcati «solo informativo»', async () => {
  const { page } = ui;
  await apri();
  const voce = (card, etichetta) => page.locator('.card-sezione', { hasText: card }).locator('.valore-item', { hasText: etichetta });
  await voce('Cripto-attività', 'Metodo di costo').getByText('solo informativo: non cambia i calcoli').waitFor();
  await voce('Imposta di bollo', 'Importo bollo').getByText(/solo informativo: per le fatture vale/).waitFor();
  assert.equal(await voce('Cripto-attività', 'Aliquota plusvalenze (%)').locator('.valore-informativo').count(), 0);
  assert.equal(await voce('Rateazione', 'Tasso interesse').locator('.valore-informativo').count(), 0);
  ui.verificaNessunErrore();
});

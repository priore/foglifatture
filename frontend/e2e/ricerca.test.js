// Simulazione utente: ricerca globale ⌘K / Ctrl+K su pagine, impostazioni, clienti e fatture del modello.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { avviaUi, tappa } from './ui.js';
import { CLI, ANNO } from '../../backend/src/flussi/datiModello.js';

// ⌘K su Mac, Ctrl+K altrove (come l'app: il browser di prova segue il sistema che lo ospita).
const TASTO = process.platform === 'darwin' ? 'Meta+k' : 'Control+k';
let ui;
before(async () => { ui = await avviaUi(); });
after(async () => { await ui.chiudi(); });

const dialogo = (page) => page.getByRole('dialog', { name: 'Cerca' });

test('⌘K / Ctrl+K apre la ricerca, Esc la chiude', async () => {
  const { page } = ui;
  await ui.vai('/dashboard');
  await page.keyboard.press(TASTO);
  await dialogo(page).waitFor();
  await page.keyboard.press('Escape');
  await dialogo(page).waitFor({ state: 'hidden' });
  await page.getByRole('button', { name: 'Cerca', exact: true }).click();
  await dialogo(page).waitFor();
  await page.mouse.click(3, 3);
  await dialogo(page).waitFor({ state: 'hidden' });
  ui.verificaNessunErrore();
});

test('pagina e impostazione: filtro, frecce e Invio', async () => {
  const { page } = ui;
  await ui.vai('/dashboard');
  await page.keyboard.press(TASTO);
  await page.getByLabel("Cerca nell'app").fill('f24');
  await page.getByRole('option', { name: 'F24', exact: true }).waitFor();
  await page.keyboard.press('Enter');
  await page.waitForURL(/\/versamenti-f24/);
  await page.keyboard.press(TASTO);
  await page.getByLabel("Cerca nell'app").fill('pec');
  await page.getByRole('option', { name: 'PEC', exact: true }).click();
  await page.waitForURL(/\/impostazioni\?passo=PEC/);
  await page.getByRole('heading', { name: 'PEC', exact: true }).first().waitFor();
  ui.verificaNessunErrore();
});

test('fattura per numero: apre la fattura del mese e del cliente', async () => {
  const { page } = ui;
  const docs = (await ui.amb.api('GET', '/api/invoice/elenco')).corpo;
  assert.ok(docs.length > 0, 'il modello ha fatture');
  const d = docs.find((x) => !x.nota);
  await ui.vai('/dashboard');
  await page.keyboard.press(TASTO);
  await page.getByLabel("Cerca nell'app").fill(`fattura ${d.numero}`);
  const caricata = page.waitForResponse((r) => r.url().includes(`/api/invoice/${d.anno}/${d.mese}/${d.clienteId}`) && r.ok());
  await page.getByRole('option', { name: new RegExp(`^Fattura ${d.numero} ·`) }).first().click();
  await page.waitForURL((u) => u.pathname === '/fattura' && u.searchParams.get('anno') === String(d.anno) && u.searchParams.get('mese') === String(d.mese));
  await page.waitForFunction((id) => localStorage.getItem('clienteAttivoId') === id, d.clienteId);
  // La vista ha caricato proprio quel documento (anno, mese e cliente letti dall'indirizzo).
  await caricata;
  ui.verificaNessunErrore();
});

test('nessun risultato: messaggio, nessun errore', async () => {
  const { page } = ui;
  await ui.vai('/dashboard');
  await page.keyboard.press(TASTO);
  await page.getByLabel("Cerca nell'app").fill('qwertyuiop');
  await page.getByText('Nessun risultato.').waitFor();
  await page.keyboard.press('Enter');
  assert.ok(await dialogo(page).isVisible(), 'Invio senza risultati non chiude');
  ui.verificaNessunErrore();
});

test('nota di credito: si trova e apre il mese e il cliente giusti', async () => {
  const { page } = ui;
  const r = await ui.amb.api('POST', `/api/invoice/${ANNO}/1/${CLI.rivalsa}/nota-credito`, { conferma: true });
  assert.equal(r.stato, 200, 'il modello permette la nota di credito sulla fattura accettata');
  const nota = (await ui.amb.api('GET', '/api/invoice/elenco')).corpo.find((x) => x.nota);
  assert.ok(nota, 'la nota di credito è nell\'elenco');
  await ui.vai('/dashboard');
  await page.keyboard.press(TASTO);
  await page.getByLabel("Cerca nell'app").fill(`nota di credito ${nota.numero}`);
  const caricata = page.waitForResponse((r) => r.url().includes(`/api/invoice/${nota.anno}/${nota.mese}/${nota.clienteId}`) && r.ok());
  await page.getByRole('option', { name: new RegExp(`^Nota di credito ${nota.numero} ·`) }).first().click();
  await page.waitForURL((u) => u.pathname === '/fattura' && u.searchParams.get('mese') === String(nota.mese) && u.searchParams.get('cliente') === nota.clienteId);
  await page.waitForFunction((id) => localStorage.getItem('clienteAttivoId') === id, nota.clienteId);
  await caricata;
  ui.verificaNessunErrore();
});

test('Ctrl+K non si apre sopra un popup vero (lista di scelta)', async () => {
  const { page } = ui;
  await ui.vai('/impostazioni?passo=Fornitore&sub=Fiscale');
  await page.locator('.select-field').first().click();
  await page.locator('.lista-box').waitFor();
  await page.keyboard.press(TASTO);
  assert.equal(await dialogo(page).count(), 0);
  await page.keyboard.press('Escape');
  ui.verificaNessunErrore();
});

test('Tab resta nella finestra', async () => {
  const { page } = ui;
  await ui.vai('/dashboard');
  await page.keyboard.press(TASTO);
  await page.getByLabel("Cerca nell'app").waitFor();
  await page.waitForFunction(() => document.activeElement?.getAttribute('aria-label') === "Cerca nell'app");
  await page.keyboard.press('Tab');
  assert.equal(await page.evaluate(() => document.activeElement.textContent), 'Chiudi');
  await page.keyboard.press('Tab');
  assert.equal(await page.evaluate(() => document.activeElement.getAttribute('aria-label')), "Cerca nell'app");
  ui.verificaNessunErrore();
});

test('rete lenta: pagine subito cercabili, «Nessun risultato» solo a caricamento finito', async () => {
  const { page } = ui;
  await ui.vai('/dashboard');
  let sblocca;
  const bloccata = new Promise((r) => { sblocca = r; });
  await page.route('**/api/invoice/elenco', async (route) => { await bloccata; await route.continue(); });
  await page.keyboard.press(TASTO);
  await page.getByLabel("Cerca nell'app").fill('f24');
  await page.getByRole('option', { name: 'F24', exact: true }).waitFor();
  await page.getByLabel("Cerca nell'app").fill('qwertyuiop');
  await page.getByText('Caricamento…').waitFor();
  assert.equal(await page.getByText('Nessun risultato.').count(), 0);
  sblocca();
  await page.getByText('Nessun risultato.').waitFor();
  await page.unroute('**/api/invoice/elenco');
  ui.verificaNessunErrore();
});

test('fatture non disponibili: messaggio vero, pagine e clienti restano', async () => {
  const { page } = ui;
  await ui.vai('/dashboard');
  await page.route('**/api/invoice/elenco', (route) => route.fulfill({ status: 500, json: { errore: 'boom' } }));
  await page.keyboard.press(TASTO);
  await page.getByText('Fatture non disponibili.').waitFor();
  await page.getByLabel("Cerca nell'app").fill('Kunde');
  await page.getByRole('option', { name: 'Kunde GmbH' }).waitFor();
  await page.unroute('**/api/invoice/elenco');
  await page.keyboard.press('Escape');
  // Solo l'errore 500 simulato è atteso: qualsiasi altro errore del browser fa fallire il test.
  assert.deepEqual(ui.errori.filter((x) => !/status of 500/.test(x)), []);
});

test('già su Fatture: la ricerca cambia mese e cliente della stessa pagina', async () => {
  const { page } = ui;
  const docs = (await ui.amb.api('GET', '/api/invoice/elenco')).corpo.filter((x) => !x.nota);
  const config = (await ui.amb.api('GET', '/api/config')).corpo;
  const attivo = (id) => config.clienti.find((c) => c.id === id)?.attivo !== false;
  const conteggio = (n) => docs.filter((x) => x.numero === n).length;
  const a = docs.find((x) => attivo(x.clienteId));
  const b = docs.find((x) => attivo(x.clienteId) && x.clienteId !== a.clienteId && conteggio(x.numero) === 1);
  assert.ok(a && b, 'il modello ha due fatture di clienti attivi diversi');
  await ui.vai(`/fattura?anno=${a.anno}&mese=${a.mese}&cliente=${a.clienteId}`);
  await page.waitForFunction((id) => localStorage.getItem('clienteAttivoId') === id, a.clienteId);
  await page.keyboard.press(TASTO);
  await page.getByLabel("Cerca nell'app").fill(`fattura ${b.numero}`);
  const caricata = page.waitForResponse((r) => r.url().includes(`/api/invoice/${b.anno}/${b.mese}/${b.clienteId}`) && r.ok());
  await page.getByRole('option', { name: new RegExp(`^Fattura ${b.numero} ·`) }).first().click();
  await caricata;
  await page.waitForFunction((id) => localStorage.getItem('clienteAttivoId') === id, b.clienteId);
  ui.verificaNessunErrore();
});

test('Fatture: se il caricamento fallisce compare l\'errore con «Riprova» e non resta il documento precedente', async () => {
  const { page } = ui;
  const docs = (await ui.amb.api('GET', '/api/invoice/elenco')).corpo.filter((x) => !x.nota);
  const attivi = new Set((await ui.amb.api('GET', '/api/config')).corpo.clienti.filter((c) => c.attivo !== false).map((c) => c.id));
  const d = docs.find((x) => attivi.has(x.clienteId));
  const altro = docs.find((x) => attivi.has(x.clienteId) && x.numero !== d.numero);
  assert.ok(d && altro, 'il modello ha due fatture di clienti attivi con numero diverso');
  const numeroDi = (n) => page.getByText(new RegExp(`n\\. ${String(n).replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}(?!\\d)`));
  await ui.vai(`/fattura?anno=${d.anno}&mese=${d.mese}&cliente=${d.clienteId}`);
  await tappa(page, 'Emetti');
  await numeroDi(d.numero).first().waitFor(); // documento caricato
  const rotta = '**/api/invoice/*/*/*/anteprima';
  await page.route(rotta, (route) => route.fulfill({ status: 500, json: { errore: 'boom' } }));
  try {
    await page.keyboard.press(TASTO);
    await page.getByLabel("Cerca nell'app").fill(`fattura ${altro.numero}`);
    await page.getByRole('option', { name: new RegExp(`^Fattura ${altro.numero} ·`) }).first().click();
    await page.getByRole('button', { name: 'Riprova' }).waitFor();
    assert.equal(await numeroDi(d.numero).count(), 0, 'il documento precedente non resta in pagina');
    assert.equal(await page.getByRole('button', { name: /Invia PEC/ }).count(), 0, 'nessun invio mentre il documento non è caricato');
  } finally {
    await page.unroute(rotta);
  }
  await page.getByRole('button', { name: 'Riprova' }).click();
  await tappa(page, 'Emetti');
  await numeroDi(altro.numero).first().waitFor();
  // solo il 500 simulato è atteso
  assert.deepEqual(ui.errori.filter((x) => !/status of 500/.test(x)), []);
});

test('già su Fatture: dopo un cambio di mese l\'indirizzo segue i selettori e la ricerca riapre la fattura', async () => {
  const { page } = ui;
  const config = (await ui.amb.api('GET', '/api/config')).corpo;
  const attivi = new Set(config.clienti.filter((c) => c.attivo !== false).map((c) => c.id));
  const d = (await ui.amb.api('GET', '/api/invoice/elenco')).corpo.find((x) => !x.nota && attivi.has(x.clienteId));
  const iniziale = `/fattura?anno=${d.anno}&mese=${d.mese}&cliente=${d.clienteId}`;
  await ui.vai(iniziale);
  const meseDi = () => new URL(page.url()).searchParams.get('mese');
  await page.locator('.fattura-azioni button[aria-label^="Mese"]:not([disabled])').first().click(); // mese precedente o successivo
  await page.waitForFunction((m) => new URL(location.href).searchParams.get('mese') !== m, String(d.mese));
  assert.notEqual(meseDi(), String(d.mese));
  await page.keyboard.press(TASTO);
  await page.getByLabel("Cerca nell'app").fill(`fattura ${d.numero}`);
  await page.getByRole('option', { name: new RegExp(`^Fattura ${d.numero} ·`) }).first().click();
  await page.waitForFunction((m) => new URL(location.href).searchParams.get('mese') === m, String(d.mese));
  ui.verificaNessunErrore();
});

test('già su Fatture: un indirizzo di cliente non disponibile avvisa e lascia la pagina com\'è', async () => {
  const { page } = ui;
  const config = (await ui.amb.api('GET', '/api/config')).corpo;
  const attivo = config.clienti.find((c) => c.attivo !== false).id;
  await ui.vai(`/fattura?anno=${ANNO}&mese=1&cliente=${attivo}`);
  await page.locator('.cliente-row').waitFor();
  await page.evaluate((anno) => {
    history.pushState(history.state, '', `/fattura?anno=${anno - 1}&mese=7&cliente=non-esiste`);
    dispatchEvent(new PopStateEvent('popstate', { state: history.state }));
  }, ANNO);
  await page.getByText('Cliente non disponibile').waitFor();
  const q = new URL(page.url()).searchParams;
  assert.deepEqual([q.get('anno'), q.get('mese'), q.get('cliente')], [String(ANNO), '1', attivo]);
  ui.verificaNessunErrore();
});

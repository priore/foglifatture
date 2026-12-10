// Simulazione utente: Alt+1…6, ⌘S / Ctrl+S sul timesheet e «Nuova fattura» nella ricerca.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { avviaUi } from './ui.js';
import { ANNO, CLI } from '../../backend/src/flussi/datiModello.js';

// Come l'app: il browser di prova segue il sistema che lo ospita.
const MOD = process.platform === 'darwin' ? 'Meta' : 'Control';
let ui;
before(async () => { ui = await avviaUi(); await ui.page.clock.setFixedTime(new Date(ANNO, 10, 16, 10)); await ui.vai('/dashboard'); await ui.page.evaluate((id) => localStorage.setItem('clienteAttivoId', id), CLI.it); });
after(async () => { await ui.chiudi(); });

// L'orologio fermo inietta uno script anche nell'iframe sandbox dell'anteprima, che lo rifiuta: solo quel messaggio è atteso.
function nessunErrore() {
  ui.errori.splice(0, ui.errori.length, ...ui.errori.filter((e) => !/frame is sandboxed and the 'allow-scripts'/.test(e)));
  ui.verificaNessunErrore();
}
const percorso = () => new URL(ui.page.url()).pathname;
const cella = (giorno) => ui.page.locator('table tbody tr').nth(giorno - 1).locator('input').first();

test('Alt+1…6 apre le sezioni; il link del menu mostra la scorciatoia', async () => {
  const { page } = ui;
  await ui.vai('/dashboard');
  for (const [n, atteso] of [[2, '/timesheet'], [3, '/fattura'], [4, '/clienti'], [5, '/versamenti-f24'], [6, '/impostazioni'], [1, '/dashboard']]) {
    await page.keyboard.press(`Alt+Digit${n}`);
    await page.waitForURL((u) => u.pathname === atteso);
  }
  assert.match(await page.locator('.sidebar a[href="/timesheet"]').getAttribute('title'), /^Timesheet mensile \((⌥|Alt\+)2\)$/);
  nessunErrore();
});

test('⌘S / Ctrl+S da una cella salva subito, senza aspettare il salvataggio automatico', async () => {
  const { page } = ui;
  await ui.vai('/timesheet');
  await cella(6).fill('09:10');
  const [richiesta] = await Promise.all([
    page.waitForRequest((r) => r.method() === 'PUT' && r.url().includes('/api/timesheet/'), { timeout: 1000 }),
    page.keyboard.press(`${MOD}+s`),
  ]);
  assert.equal(richiesta.postDataJSON().giorni[5].inizioMattina, '09:10');
  await page.getByRole('button', { name: 'Salvato' }).waitFor();
  nessunErrore();
});

test('Alt+cifra non agisce mentre si scrive né con un popup aperto', async () => {
  const { page } = ui;
  await ui.vai('/timesheet');
  await cella(1).click();
  await page.keyboard.press('Alt+Digit3');
  await page.waitForTimeout(300);
  assert.equal(percorso(), '/timesheet');
  await page.getByRole('button', { name: 'Altro', exact: true }).click();
  await page.locator('.lista-box').waitFor();
  await page.keyboard.press('Alt+Digit3');
  await page.waitForTimeout(300);
  assert.equal(percorso(), '/timesheet');
  assert.equal(await page.locator('.lista-box').count(), 1);
  await page.keyboard.press('Escape');
  await page.locator('.lista-box').waitFor({ state: 'detached' });
  await page.keyboard.press('Alt+Digit3');
  await page.waitForURL((u) => u.pathname === '/fattura');
  nessunErrore();
});

test('ricerca: «Nuova fattura» apre le Fatture sul mese di oggi, anche dopo averne guardato un altro', async () => {
  const { page } = ui;
  await ui.vai(`/fattura?anno=${ANNO}&mese=3`);
  await page.getByRole('button', { name: 'Vai a mese/anno...' }).filter({ hasText: 'Marzo' }).waitFor();
  await page.locator('.sidebar a[href="/clienti"]').click();
  await page.keyboard.press(`${MOD}+k`);
  await page.getByLabel("Cerca nell'app").fill('nuova fattura');
  await page.getByRole('option', { name: 'Nuova fattura', exact: true }).click();
  await page.waitForURL((u) => u.pathname === '/fattura' && u.searchParams.get('mese') === '11' && u.searchParams.get('anno') === String(ANNO));
  await page.getByRole('button', { name: 'Vai a mese/anno...' }).filter({ hasText: 'Novembre' }).waitFor();
  nessunErrore();
});

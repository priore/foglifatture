// Salvataggio automatico delle ore: salvataggio dopo una pausa, ore digitate durante il salvataggio, cambio mese,
// conflitto con una modifica fatta altrove, errore del server.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { avviaUi, pulsante, guastaSalvataggioOre } from './ui.js';
import { ANNO, CLI } from '../../backend/src/flussi/datiModello.js';

let ui;
before(async () => { ui = await avviaUi(); await ui.page.clock.setFixedTime(new Date(ANNO, 10, 16, 10)); await ui.vai('/timesheet'); await ui.page.evaluate((id) => localStorage.setItem('clienteAttivoId', id), CLI.it); });
after(async () => { await ui.chiudi(); });

// Orologio del browser fermo a un mese fisso del modello: il test non dipende dal giorno in cui gira.
const oggi = new Date(ANNO, 10, 16, 10);
const URL_API = `/api/timesheet/${oggi.getFullYear()}/${oggi.getMonth() + 1}/${CLI.it}`;
// L'orologio fermo inietta uno script anche nell'iframe sandbox dell'anteprima, che lo rifiuta: solo quel messaggio è atteso.
function nessunErrore(attesi = /(?!)/) {
  ui.errori.splice(0, ui.errori.length, ...ui.errori.filter((e) => !/frame is sandboxed and the 'allow-scripts'/.test(e) && !attesi.test(e)));
  ui.verificaNessunErrore();
}
const sulServer = async () => (await ui.amb.api('GET', URL_API)).corpo;
const cella = (giorno, n = 0) => ui.page.locator('table tbody tr').nth(giorno - 1).locator('input').nth(n);
const scritto = () => ui.page.waitForResponse((r) => r.request().method() === 'PUT' && r.url().includes('/api/timesheet/'));
async function apri() { await ui.vai('/timesheet'); await cella(1).waitFor(); }
// Scrittura «da altrove» (come Siri): PUT senza revisione.
async function scriviAltrove(giorno, valore) {
  const t = await sulServer();
  t.giorni[giorno - 1].inizioMattina = valore;
  assert.equal((await ui.amb.api('PUT', URL_API, { giorni: t.giorni })).stato, 200);
}

test('le ore si salvano da sole e restano dopo la ricarica', async () => {
  const { page } = ui;
  await apri();
  await Promise.all([scritto(), cella(6).fill('09:10')]);
  await pulsante(page, 'Salvato').waitFor();
  await page.reload();
  await cella(6).waitFor();
  assert.equal(await cella(6).inputValue(), '09:10');
  nessunErrore();
});

test('ore digitate mentre si salva: non vengono perse e partono con il salvataggio successivo, senza conflitto', async (t) => {
  const { page } = ui;
  await apri();
  await page.route(`**${URL_API}`, async (route) => {
    if (route.request().method() === 'PUT') await new Promise((ok) => setTimeout(ok, 800));
    await route.fallback();
  });
  t.after(() => page.unroute(`**${URL_API}`));
  const partito = page.waitForRequest((r) => r.method() === 'PUT');
  await cella(7).fill('09:20');
  await partito;
  await cella(8).fill('09:30');
  await scritto();
  await scritto();
  const dati = await sulServer();
  assert.deepEqual([dati.giorni[6].inizioMattina, dati.giorni[7].inizioMattina], ['09:20', '09:30']);
  assert.equal(await cella(8).inputValue(), '09:30');
  assert.equal(await page.getByRole('alertdialog').count(), 0);
  nessunErrore();
});

test('cambio mese subito dopo aver digitato: salva nel mese giusto senza chiedere', async () => {
  const { page } = ui;
  await apri();
  await cella(9).fill('09:40');
  await Promise.all([scritto(), page.getByRole('button', { name: 'Mese successivo' }).click()]);
  const prossimo = new Date(oggi.getFullYear(), oggi.getMonth() + 1, 1);
  await page.getByRole('heading', { name: `Timesheet — ${prossimo.getMonth() + 1}/${prossimo.getFullYear()}` }).waitFor();
  await page.waitForTimeout(2000); // un timer rimasto non deve scrivere nel mese nuovo
  assert.equal((await sulServer()).giorni[8].inizioMattina, '09:40');
  const altro = (await ui.amb.api('GET', `/api/timesheet/${prossimo.getFullYear()}/${prossimo.getMonth() + 1}/${CLI.it}`)).corpo;
  assert.equal(altro.rev, 0);
  assert.equal(await page.getByRole('alertdialog').count(), 0);
  await page.getByRole('button', { name: 'Mese precedente' }).click();
  nessunErrore();
});

test('ore cambiate altrove: Annulla sospende, «Tieni le mie» sovrascrive, «Usa quelle salvate» ricarica', async () => {
  const { page } = ui;
  await apri();
  const dialogo = page.getByRole('alertdialog', { name: 'Ore cambiate altrove' });
  await scriviAltrove(10, '07:00');
  await cella(11).fill('09:50');
  await dialogo.waitFor({ state: 'visible' });
  assert.match(await dialogo.innerText(), /Le tue: [\d.]+ h · Salvate: [\d.]+ h/);
  await dialogo.getByRole('button', { name: 'Annulla' }).click();
  await dialogo.waitFor({ state: 'hidden' });
  const riprova = pulsante(page, 'Non salvato · Riprova');
  await riprova.waitFor();
  await page.waitForTimeout(2000);
  assert.equal(await dialogo.count(), 0, 'in sospeso: nessun nuovo tentativo da solo');
  assert.equal((await sulServer()).giorni[9].inizioMattina, '07:00');
  await riprova.click();
  await dialogo.waitFor({ state: 'visible' });
  await Promise.all([page.waitForResponse((r) => r.request().method() === 'PUT' && r.status() === 200), dialogo.getByRole('button', { name: 'Tieni le mie' }).click()]);
  let dati = await sulServer();
  assert.equal(dati.giorni[10].inizioMattina, '09:50');
  assert.notEqual(dati.giorni[9].inizioMattina, '07:00', 'vince la versione a video');

  await scriviAltrove(12, '06:30');
  await cella(13).fill('05:00');
  await dialogo.waitFor({ state: 'visible' });
  await dialogo.getByRole('button', { name: 'Usa quelle salvate' }).click();
  await dialogo.waitFor({ state: 'hidden' });
  assert.equal(await cella(12).inputValue(), '06:30');
  assert.notEqual(await cella(13).inputValue(), '05:00');
  // La revisione è allineata: la modifica successiva si salva senza altre domande.
  await Promise.all([scritto(), cella(14).fill('08:15')]);
  dati = await sulServer();
  assert.deepEqual([dati.giorni[11].inizioMattina, dati.giorni[13].inizioMattina], ['06:30', '08:15']);
  nessunErrore();
});

test('errore del server: «Non salvato», uscendo si chiede cosa fare; «Riprova» salva', async (t) => {
  const { page } = ui;
  await apri();
  await page.route(`**${URL_API}`, (route) => (route.request().method() === 'PUT' ? route.fulfill({ status: 500, json: { errore: 'guasto di prova' } }) : route.fallback()));
  t.after(() => page.unroute(`**${URL_API}`));
  await cella(15).fill('09:05');
  const riprova = pulsante(page, 'Non salvato · Riprova');
  await riprova.waitFor();
  await page.getByText('Salvataggio non riuscito: guasto di prova').waitFor();
  await page.getByRole('button', { name: 'Mese successivo' }).click();
  const dialogo = page.getByRole('alertdialog', { name: 'Modifiche non salvate' });
  await dialogo.waitFor({ state: 'visible' });
  await dialogo.getByRole('button', { name: 'Annulla' }).click();
  assert.equal(await cella(15).inputValue(), '09:05');
  await page.unroute(`**${URL_API}`);
  await Promise.all([scritto(), riprova.click()]);
  await pulsante(page, 'Salvato').waitFor();
  assert.equal((await sulServer()).giorni[14].inizioMattina, '09:05');
  // Il 500 è voluto: si toglie solo il suo messaggio di console.
  nessunErrore(/status of 500/);
});

test('conflitto scoperto premendo «Salva» in «Modifiche non salvate»: la domanda compare e si resta sul mese', async () => {
  const { page } = ui;
  await apri();
  const ripara = await guastaSalvataggioOre(page);
  await cella(16).fill('09:15');
  await pulsante(page, 'Non salvato · Riprova').waitFor();
  await page.getByRole('button', { name: 'Mese successivo' }).click();
  const uscita = page.getByRole('alertdialog', { name: 'Modifiche non salvate' });
  await uscita.waitFor({ state: 'visible' });
  await ripara();
  await scriviAltrove(17, '06:45');
  await uscita.getByRole('button', { name: 'Salva' }).click();
  const conflitto = page.getByRole('alertdialog', { name: 'Ore cambiate altrove' });
  await conflitto.waitFor({ state: 'visible' });
  await conflitto.getByRole('button', { name: 'Annulla' }).click();
  await conflitto.waitFor({ state: 'hidden' });
  await page.getByRole('heading', { name: `Timesheet — 11/${ANNO}` }).waitFor();
  assert.equal(await cella(16).inputValue(), '09:15');
  assert.equal((await sulServer()).giorni[16].inizioMattina, '06:45');
  // Si chiude il conflitto: la pagina non resta con ore in sospeso per i test seguenti.
  await pulsante(page, 'Non salvato · Riprova').click();
  await conflitto.getByRole('button', { name: 'Usa quelle salvate' }).click();
  await conflitto.waitFor({ state: 'hidden' });
  // Il 503 e il 409 sono voluti.
  nessunErrore(/status of (503|409)/);
});

test('mentre il mese si carica la griglia non è modificabile: nessuna ora digitata va persa in silenzio', async (t) => {
  const { page } = ui;
  await apri();
  let lascia;
  const attesa = new Promise((ok) => { lascia = ok; });
  await page.route('**/api/timesheet/*/*/*', async (route) => { await attesa; await route.fallback(); });
  t.after(() => page.unroute('**/api/timesheet/*/*/*'));
  const griglia = page.locator('.card', { hasText: 'Griglia giornaliera' }).first();
  await page.locator('.timesheet-azioni button[aria-label^="Mese"]:not([disabled])').first().click();
  await page.locator('.card[inert]').waitFor();
  assert.ok(await pulsante(page, 'Salva').isDisabled());
  lascia();
  await page.locator('.card[inert]').waitFor({ state: 'detached' });
  assert.equal(await griglia.getAttribute('inert'), null);
  nessunErrore();
});

test('primo caricamento non riuscito: «Salva» è disattivato, il mese su disco non viene svuotato', async (t) => {
  const { page } = ui;
  const prima = await sulServer();
  await page.route(`**${URL_API}`, (route) => (route.request().method() === 'GET' ? route.fulfill({ status: 503, json: { errore: 'non disponibile' } }) : route.fallback()));
  t.after(() => page.unroute(`**${URL_API}`));
  await ui.vai('/timesheet');
  await page.getByRole('alertdialog').waitFor();
  await page.keyboard.press('Escape');
  assert.ok(await pulsante(page, 'Salva').isDisabled());
  assert.deepEqual(await sulServer(), prima);
  // Senza giorni caricati l'export VMS resta visibile ma disattivato, con il motivo.
  await pulsante(page, 'Altro').click();
  const voce = page.getByText('Esporta CSV per import VMS (nessuna ora registrata)');
  await voce.waitFor();
  await page.keyboard.press('Escape');
});

test('uscita dalla pagina dal menu con ore non salvate: si chiede, «Annulla» resta, «Scarta» esce senza scrivere', async (t) => {
  const { page } = ui;
  await apri();
  const prima = await sulServer();
  t.after(await guastaSalvataggioOre(page));
  await cella(18).fill('09:25');
  await pulsante(page, 'Non salvato · Riprova').waitFor();
  const clienti = page.locator('.sidebar').getByRole('link', { name: /Clienti/ }).first();
  const dialogo = page.getByRole('alertdialog', { name: 'Modifiche non salvate' });
  await clienti.click();
  await dialogo.getByRole('button', { name: 'Annulla' }).click();
  assert.match(page.url(), /\/timesheet/);
  assert.equal(await cella(18).inputValue(), '09:25');
  await clienti.click();
  await dialogo.getByRole('button', { name: 'Scarta' }).click();
  await page.waitForURL(/\/clienti/);
  assert.deepEqual(await sulServer(), prima);
  nessunErrore(/status of 503/);
});

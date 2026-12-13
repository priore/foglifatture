// Simulazione utente: prima configurazione guidata su archivio nuovo (benvenuto, due passi, «Sei pronto», «Più tardi»)
// e popup «Completa i dati» prima di scaricare l'XML. Sul modello completo la guida non compare.
import { test, after } from 'node:test';
import assert from 'node:assert/strict';
import { avviaUi } from './ui.js';

const aperte = [];
async function nuovo(opz = {}) { const ui = await avviaUi({ conModello: false, ...opz }); aperte.push(ui); return ui; }
after(async () => { for (const ui of aperte) await ui.chiudi(); });

// «Altro» è una lista: si sceglie la voce e si conferma con OK.
async function scegliXml(page) {
  await page.getByText('Scarica fattura elettronica (XML)').click();
  await page.locator('.cal-box').getByRole('button', { name: 'OK', exact: true }).click();
}
const popup = (page) => page.locator('.cal-box.modulo-box');

test('sul modello completo la prima configurazione non compare', async () => {
  const ui = await avviaUi(); aperte.push(ui);
  await ui.vai('/dashboard');
  await ui.page.waitForTimeout(500);
  assert.equal(await popup(ui.page).count(), 0);
  ui.verificaNessunErrore();
});

test('archivio nuovo, «Registro le ore»: benvenuto, due passi, «Registra le ore» apre il Timesheet', async () => {
  const ui = await nuovo(); const { page } = ui;
  await ui.vai('/dashboard');
  await popup(page).getByRole('heading', { name: /Benvenuto in/ }).waitFor();
  assert.match(await popup(page).innerText(), /I dati sono conservati nell'archivio che scegli/);
  await page.getByRole('button', { name: 'Inizia', exact: true }).click();
  await popup(page).getByRole('heading', { name: 'Il tuo primo cliente' }).waitFor();
  assert.equal(await page.evaluate(() => document.activeElement?.id), 'prima-cliente-nome', 'il focus parte dal primo campo');
  // Errori in riga, nessun dialogo nativo: nome e tariffa vuoti.
  await page.getByRole('button', { name: 'Continua', exact: true }).click();
  await popup(page).getByText('Campo obbligatorio: Nome del cliente').waitFor();
  await popup(page).getByText('La tariffa oraria deve essere maggiore di zero').waitFor();
  await page.getByLabel('Nome del cliente').fill('Studio Esempio Srl');
  await page.getByLabel('Tariffa oraria (€)').fill('45,50');
  await page.getByRole('button', { name: 'Continua', exact: true }).click();
  await popup(page).getByRole('heading', { name: 'I tuoi dati' }).waitFor();
  await page.getByLabel('Nome o ragione sociale').fill('Mario Bianchi');
  await page.getByLabel('Partita IVA').fill('1234567');
  await page.getByRole('button', { name: 'Continua', exact: true }).click();
  await popup(page).getByText('La partita IVA ha undici cifre').waitFor();
  await page.getByLabel('Partita IVA').fill('01234567890');
  await page.getByRole('button', { name: 'Continua', exact: true }).click();
  await popup(page).getByRole('heading', { name: 'Sei pronto' }).waitFor();
  await page.getByRole('button', { name: 'Registra le ore', exact: true }).click();
  await page.waitForURL(/\/timesheet/);
  const c = (await ui.amb.api('GET', '/api/config')).corpo;
  assert.equal(c.clienti.length, 1);
  assert.equal(c.clienti[0].denominazione, 'Studio Esempio Srl');
  assert.equal(c.clienti[0].tariffaOraria, 45.5);
  assert.equal(c.fornitore.partitaIva, '01234567890');
  assert.equal(c.primaConfigurazioneChiusa, true);
  // Ricaricando non si ripropone.
  await ui.vai('/dashboard');
  await page.waitForTimeout(500);
  assert.equal(await popup(page).count(), 0);
  ui.verificaNessunErrore();
});

test('«Faccio solo le fatture»: nessuna tariffa, «Crea la prima fattura» apre Fatture', async () => {
  const ui = await nuovo(); const { page } = ui;
  await ui.vai('/dashboard');
  await page.getByRole('button', { name: 'Inizia', exact: true }).click();
  await page.getByLabel('Nome del cliente').fill('Cliente Solo Fatture');
  // Da tastiera: una sola tappa con Tab, le frecce passano da una voce all'altra.
  await page.getByRole('radio', { name: /Registro le ore/ }).focus();
  await page.keyboard.press('ArrowDown');
  assert.equal(await page.getByRole('radio', { name: /Faccio solo le fatture/ }).getAttribute('aria-checked'), 'true');
  assert.equal(await page.getByRole('radio', { name: /Registro le ore/ }).getAttribute('tabindex'), '-1');
  assert.equal(await page.getByLabel('Tariffa oraria (€)').count(), 0);
  await page.getByRole('button', { name: 'Continua', exact: true }).click();
  await page.getByLabel('Nome o ragione sociale').fill('Mario Bianchi');
  await page.getByLabel('Partita IVA').fill('01234567890');
  await page.getByRole('button', { name: 'Continua', exact: true }).click();
  await page.getByRole('button', { name: 'Crea la prima fattura', exact: true }).click();
  await page.waitForURL(/\/fattura/);
  assert.equal((await ui.amb.api('GET', '/api/config')).corpo.clienti[0].gestione, 'fatture');
  ui.verificaNessunErrore();
});

test('finita la guida la card «Per iniziare» si aggiorna senza ricaricare', async () => {
  const ui = await nuovo(); const { page } = ui;
  await ui.vai('/dashboard');
  await page.getByRole('button', { name: 'Inizia', exact: true }).click();
  await page.getByLabel('Nome del cliente').fill('Studio Esempio Srl');
  await page.getByLabel('Tariffa oraria (€)').fill('40');
  await page.getByRole('button', { name: 'Continua', exact: true }).click();
  await page.getByLabel('Nome o ragione sociale').fill('Mario Bianchi');
  await page.getByLabel('Partita IVA').fill('01234567890');
  await page.getByRole('button', { name: 'Continua', exact: true }).click();
  await page.getByRole('button', { name: 'Vai alla dashboard', exact: true }).click();
  const card = page.locator('.card', { has: page.getByRole('heading', { name: 'Per iniziare', exact: true }) });
  await card.getByText(/^2 di \d$/).waitFor();
  ui.verificaNessunErrore();
});

test('Esc chiude solo per la sessione: la guida si ripropone al prossimo avvio', async () => {
  const ui = await nuovo(); const { page } = ui;
  await ui.vai('/dashboard');
  await popup(page).waitFor();
  await page.keyboard.press('Escape');
  await popup(page).waitFor({ state: 'detached' });
  await page.waitForTimeout(300);
  assert.equal((await ui.amb.api('GET', '/api/config')).corpo.primaConfigurazioneChiusa, false);
  await ui.vai('/dashboard');
  await popup(page).getByRole('heading', { name: /Benvenuto in/ }).waitFor();
  ui.verificaNessunErrore();
});

test('«Più tardi» chiude per sempre e la card «Per iniziare» resta', async () => {
  const ui = await nuovo(); const { page } = ui;
  await ui.vai('/dashboard');
  await popup(page).waitFor();
  await page.getByRole('button', { name: 'Più tardi', exact: true }).click();
  await popup(page).waitFor({ state: 'detached' });
  // Il flag si scrive dopo la chiusura: si aspetta che arrivi.
  for (let i = 0; i < 20 && !(await ui.amb.api('GET', '/api/config')).corpo.primaConfigurazioneChiusa; i++) await page.waitForTimeout(100);
  assert.equal((await ui.amb.api('GET', '/api/config')).corpo.primaConfigurazioneChiusa, true);
  await ui.vai('/dashboard');
  await page.waitForTimeout(500);
  assert.equal(await popup(page).count(), 0);
  await page.getByRole('heading', { name: 'Per iniziare', exact: true }).waitFor();
  ui.verificaNessunErrore();
});

test('archivio con dati parziali (solo cliente disattivato, o fornitore con il solo nome): la guida non compare e nulla viene sovrascritto', async () => {
  for (const preparazione of [
    (c) => ({ clienti: c.clienti.map((x, i) => (i === 0 ? { ...x, denominazione: 'Vecchio Cliente', attivo: false, partitaIva: '01234567890' } : x)) }),
    () => ({ fornitore: { denominazione: 'Solo Nome' } }),
  ]) {
    const ui = await nuovo(); const { page } = ui;
    const c = (await ui.amb.api('GET', '/api/config')).corpo;
    await ui.amb.api('PUT', '/api/config', preparazione(c));
    const prima = JSON.stringify((await ui.amb.api('GET', '/api/config')).corpo);
    await ui.vai('/dashboard');
    await page.waitForTimeout(700);
    assert.equal(await popup(page).count(), 0);
    assert.equal(JSON.stringify((await ui.amb.api('GET', '/api/config')).corpo), prima);
    ui.verificaNessunErrore();
  }
});

test('termini non accettati: la guida aspetta e compare dopo', async () => {
  const ui = await nuovo({ terminiAccettati: false }); const { page } = ui;
  await ui.vai('/dashboard');
  await page.getByRole('dialog', { name: "Termini d'uso" }).waitFor();
  assert.equal(await popup(page).count(), 0);
  await page.locator('#termini-accetto').check();
  await page.locator('#termini-specifica').check();
  await page.getByRole('button', { name: /^Accett/ }).click();
  await popup(page).getByRole('heading', { name: /Benvenuto in/ }).waitFor();
  ui.verificaNessunErrore();
});

test('«Completa i dati»: prima del download XML elenca i campi mancanti, controlla i formati e salva', async () => {
  const ui = await avviaUi({ scriptIniziale: () => localStorage.setItem('clienteAttivoId', 'cli-it-0001') }); aperte.push(ui); const { page } = ui;
  // Il modello ha l'anagrafica piena: si svuota il codice fiscale del fornitore per provocare il popup.
  const c = (await ui.amb.api('GET', '/api/config')).corpo;
  await ui.amb.api('PUT', '/api/config', { fornitore: { ...c.fornitore, codiceFiscale: '' } });
  await ui.vai('/fattura?anno=2026&mese=3');
  await page.getByRole('button', { name: 'Altro', exact: true }).filter({ visible: true }).first().click();
  await scegliXml(page);
  const p = popup(page);
  await p.getByRole('heading', { name: 'Completa i dati' }).waitFor();
  assert.equal(await p.getByLabel('Codice fiscale').count(), 1);
  assert.equal(await p.getByLabel('Partita IVA').count(), 0, 'i dati già presenti non si richiedono');
  await p.getByLabel('Codice fiscale').fill('xx');
  await p.getByRole('button', { name: 'Salva', exact: true }).click();
  await p.getByText(/Il codice fiscale ha sedici caratteri/).waitFor();
  await p.getByRole('button', { name: 'Annulla', exact: true }).click();
  await p.waitFor({ state: 'detached' });
  assert.equal((await ui.amb.api('GET', '/api/config')).corpo.fornitore.codiceFiscale, '', 'Annulla non salva');
  // Si riapre e si completa.
  await page.getByRole('button', { name: 'Altro', exact: true }).filter({ visible: true }).first().click();
  await scegliXml(page);
  await popup(page).getByLabel('Codice fiscale').fill('BNCMRA80A01H501U');
  await popup(page).getByRole('button', { name: 'Salva', exact: true }).click();
  await popup(page).waitFor({ state: 'detached' });
  assert.equal((await ui.amb.api('GET', '/api/config')).corpo.fornitore.codiceFiscale, 'BNCMRA80A01H501U');
  ui.verificaNessunErrore();
});

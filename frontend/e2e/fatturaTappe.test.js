// Simulazione utente: dal Timesheet a «Crea fattura», mese condiviso, pagina Fattura in tre tappe.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { avviaUi, pulsante, tappa, guastaSalvataggioOre } from './ui.js';
import { CLI, ANNO } from '../../backend/src/flussi/datiModello.js';

let ui;
before(async () => { ui = await avviaUi(); });
after(async () => { await ui.chiudi(); });

const riga = (page, giorno) => page.locator('table tbody tr').nth(Number(giorno) - 1);
const dalMenu = (page, nome) => page.getByRole('link', { name: nome }).first().click();

test('mese condiviso: dalla Fattura al Timesheet si resta sullo stesso mese', async () => {
  const { page } = ui;
  await ui.vai(`/fattura?anno=2026&mese=3&cliente=${CLI.btc}`);
  await dalMenu(page, /Timesheet/);
  await page.getByRole('heading', { name: 'Timesheet — 3/2026' }).waitFor();
  ui.verificaNessunErrore();
});

test('«Crea fattura» dal timesheet apre la fattura dello stesso cliente e mese', async () => {
  const { page } = ui;
  await ui.vai(`/fattura?anno=2026&mese=3&cliente=${CLI.btc}`);
  await dalMenu(page, /Timesheet/);
  await page.getByRole('heading', { name: 'Timesheet — 3/2026' }).waitFor();
  await riga(page, '01').locator('input').first().waitFor();
  await pulsante(page, 'Crea fattura').click();
  await page.waitForURL(/\/fattura\?/);
  const u = new URL(page.url());
  assert.deepEqual([u.searchParams.get('anno'), u.searchParams.get('mese'), u.searchParams.get('cliente')], ['2026', '3', CLI.btc]);
  await page.getByRole('tab', { name: /Prepara/ }).waitFor();
  ui.verificaNessunErrore();
});

test('«Crea fattura» con salvataggio non riuscito chiede cosa fare: Annulla resta, Scarta procede senza richiedere', async (prova) => {
  const { page } = ui;
  await ui.vai(`/fattura?anno=2026&mese=3&cliente=${CLI.btc}`);
  await dalMenu(page, /Timesheet/);
  await page.getByRole('heading', { name: 'Timesheet — 3/2026' }).waitFor();
  await riga(page, '01').locator('input').first().waitFor();
  prova.after(await guastaSalvataggioOre(page));
  await riga(page, '04').locator('input').nth(0).fill('08:30');
  await pulsante(page, 'Crea fattura').click();
  const dialogo = page.getByRole('alertdialog', { name: 'Modifiche non salvate' });
  await dialogo.waitFor({ state: 'visible' });
  await dialogo.getByRole('button', { name: 'Annulla' }).click();
  await dialogo.waitFor({ state: 'hidden' });
  assert.match(page.url(), /\/timesheet/, 'Annulla resta sul timesheet');
  await pulsante(page, 'Crea fattura').click();
  await dialogo.waitFor({ state: 'visible' });
  await dialogo.getByRole('button', { name: 'Scarta' }).click();
  await page.waitForURL(/\/fattura\?/);
  assert.equal(await dialogo.count(), 0, 'nessuna seconda domanda in uscita');
  const t = (await ui.amb.api('GET', `/api/timesheet/2026/3/${CLI.btc}`)).corpo;
  assert.notEqual(t.giorni[3].inizioMattina, '08:30', 'Scarta non salva le ore');
  ui.verificaNessunErrore();
});

test('«Crea fattura» è disattivato con il motivo quando il mese non ha ore', async () => {
  const { page } = ui;
  await ui.vai(`/fattura?anno=2027&mese=1&cliente=${CLI.btc}`);
  await dalMenu(page, /Timesheet/);
  await page.getByRole('heading', { name: 'Timesheet — 1/2027' }).waitFor();
  const bottone = pulsante(page, 'Crea fattura');
  await bottone.waitFor();
  assert.equal(await bottone.isDisabled(), true);
  await page.getByText('Registra delle ore in questo mese per creare la fattura.').waitFor();
  ui.verificaNessunErrore();
});

test('fattura in tre tappe: mese senza fattura parte da Prepara, Emetti e Incassa spiegano cosa manca', async () => {
  const { page } = ui;
  await ui.vai(`/fattura?anno=2027&mese=1&cliente=${CLI.it}`);
  const prepara = page.getByRole('tab', { name: /Prepara/ });
  await prepara.waitFor();
  assert.equal(await prepara.getAttribute('aria-selected'), 'true');
  await tappa(page, 'Emetti');
  await page.getByText('Fattura non ancora generata.').waitFor();
  await pulsante(page, 'Altro').click();
  // Una voce disattivata resta in elenco come testo con il motivo, non è selezionabile.
  await page.getByText('Scarica fattura elettronica (genera prima la fattura)').waitFor();
  assert.equal(await page.getByRole('option', { name: /Scarica fattura elettronica/ }).count(), 0, 'senza fattura l\'XML non si può scegliere');
  await page.getByRole('option', { name: 'Scarica PDF' }).waitFor();
  await page.keyboard.press('Escape');
  await tappa(page, 'Incassa');
  const btc = pulsante(page, /Registra incasso in BTC/);
  assert.equal(await btc.isDisabled(), true);
  assert.equal(await pulsante(page, /Registra incasso in valuta estera/).isDisabled(), true);
  await page.getByText('Genera prima la fattura per poter registrare un incasso.').first().waitFor();
  ui.verificaNessunErrore();
});

test('fattura già incassata in parte: si apre su «Incassa» con i pagamenti', async () => {
  const { page } = ui;
  const mesi = (await ui.amb.api('GET', '/api/invoice')).corpo;
  let scelta = null;
  for (const m of mesi) {
    const f = (await ui.amb.api('GET', `/api/invoice/${m.anno}/${m.mese}/${m.clienteId}`)).corpo;
    if (f?.pagamenti?.length && !f.importataDaStorico) { scelta = { ...m, f }; break; }
  }
  assert.ok(scelta, 'il modello ha una fattura con pagamenti');
  await ui.vai(`/fattura?anno=${scelta.anno}&mese=${scelta.mese}&cliente=${scelta.clienteId}`);
  const incassa = page.getByRole('tab', { name: /Incassa/ });
  await incassa.waitFor();
  assert.equal(await incassa.getAttribute('aria-selected'), 'true');
  await page.getByText(/Registra incasso in BTC/).first().waitFor();
  ui.verificaNessunErrore();
});

test('«Crea fattura» con ore non salvate: «Salva» le salva e poi apre la fattura', async () => {
  const { page } = ui;
  await ui.vai(`/fattura?anno=2026&mese=3&cliente=${CLI.btc}`);
  await dalMenu(page, /Timesheet/);
  await page.getByRole('heading', { name: 'Timesheet — 3/2026' }).waitFor();
  await riga(page, '01').locator('input').first().waitFor();
  const ripara = await guastaSalvataggioOre(page);
  await riga(page, '05').locator('input').nth(0).fill('07:15');
  await pulsante(page, 'Crea fattura').click();
  const dialogo = page.getByRole('alertdialog', { name: 'Modifiche non salvate' });
  await dialogo.waitFor({ state: 'visible' });
  await ripara();
  await Promise.all([page.waitForResponse((r) => r.request().method() === 'PUT' && /\/timesheet/.test(r.url())), dialogo.getByRole('button', { name: 'Salva', exact: true }).click()]);
  await page.waitForURL(/\/fattura\?/);
  const t = (await ui.amb.api('GET', `/api/timesheet/2026/3/${CLI.btc}`)).corpo;
  assert.equal(t.giorni[4].inizioMattina, '07:15');
  ui.verificaNessunErrore();
});

test('mese condiviso anche dal Timesheet alla Fattura, senza parametri nel percorso', async () => {
  const { page } = ui;
  await ui.vai(`/fattura?anno=2026&mese=3&cliente=${CLI.btc}`);
  await dalMenu(page, /Timesheet/);
  await page.getByRole('heading', { name: 'Timesheet — 3/2026' }).waitFor();
  await dalMenu(page, /Fatture/);
  await page.getByRole('tab', { name: /Prepara|Emetti|Incassa/ }).first().waitFor();
  assert.match(await page.getByRole('button', { name: 'Vai a mese/anno...' }).innerText(), /Marzo\s+2026/);
  ui.verificaNessunErrore();
});

test('mese non valido nel percorso: si ignora e resta il mese corrente', async () => {
  const { page } = ui;
  const oggi = new Date();
  await ui.vai(`/fattura?anno=abc&mese=13&cliente=${CLI.btc}`);
  await dalMenu(page, /Timesheet/);
  await page.getByRole('heading', { name: `Timesheet — ${oggi.getMonth() + 1}/${oggi.getFullYear()}` }).waitFor();
  ui.verificaNessunErrore();
});

test('fattura scartata dallo SDI: lo stato con il motivo è visibile in ogni tappa e porta a Emetti', async () => {
  const { page } = ui;
  // Il modello contiene una fattura scartata dallo SDI (ricevuta NS archiviata).
  const v = { anno: ANNO, mese: 1, clienteId: CLI.ue };
  await ui.vai(`/fattura?anno=${v.anno}&mese=${v.mese}&cliente=${v.clienteId}`);
  await page.getByRole('tab', { name: /Emetti/ }).waitFor();
  assert.equal(await page.getByRole('tab', { name: /Emetti/ }).getAttribute('aria-selected'), 'true', 'una scartata si apre su Emetti');
  for (const nome of ['Prepara', 'Emetti', 'Incassa']) {
    await tappa(page, nome);
    await page.getByText('Scartata dallo SDI').first().waitFor();
  }
  await tappa(page, 'Prepara');
  await pulsante(page, 'Correggi e reinvia').click();
  assert.equal(await page.getByRole('tab', { name: /Emetti/ }).getAttribute('aria-selected'), 'true');
  ui.verificaNessunErrore();
});

test('«Crea fattura» con ore solo non salvate: dopo «Scarta» non si apre la fattura di un mese vuoto', async (prova) => {
  const { page } = ui;
  await ui.vai(`/fattura?anno=2027&mese=1&cliente=${CLI.btc}`);
  await dalMenu(page, /Timesheet/);
  await page.getByRole('heading', { name: 'Timesheet — 1/2027' }).waitFor();
  await riga(page, '01').locator('input').first().waitFor();
  prova.after(await guastaSalvataggioOre(page));
  await riga(page, '05').locator('input').nth(0).fill('09:00');
  await riga(page, '05').locator('input').nth(1).fill('13:00');
  const bottone = pulsante(page, 'Crea fattura');
  await page.waitForFunction(() => [...document.querySelectorAll('button')].some((b) => b.textContent.includes('Crea fattura') && !b.disabled));
  await bottone.click();
  const dialogo = page.getByRole('alertdialog', { name: 'Modifiche non salvate' });
  await dialogo.waitFor({ state: 'visible' });
  await dialogo.getByRole('button', { name: 'Scarta' }).click();
  await dialogo.waitFor({ state: 'hidden' });
  await page.getByText('Registra delle ore in questo mese per creare la fattura.').waitFor();
  assert.match(page.url(), /\/timesheet/, 'si resta sul timesheet');
  ui.verificaNessunErrore();
});

test('fattura già inviata e in attesa: «Invia PEC a SDI» chiede prima se inviarla di nuovo; Annulla non invia nulla', async () => {
  const { page } = ui;
  // Il modello non ha una fattura inviata senza ricevuta: si simula davanti alla pagina aggiungendo un invio alla fattura letta.
  const mesi = (await ui.amb.api('GET', '/api/invoice')).corpo;
  let scelta = null;
  for (const m of mesi) {
    const f = (await ui.amb.api('GET', `/api/invoice/${m.anno}/${m.mese}/${m.clienteId}`)).corpo;
    const r = (await ui.amb.api('GET', `/api/invoice/${m.anno}/${m.mese}/${m.clienteId}/ricevute-sdi`)).corpo;
    if (f && !f.invii?.length && !f.importataDaStorico && !r.length) { scelta = m; break; }
  }
  assert.ok(scelta, 'il modello ha una fattura generata mai inviata');
  const percorsoFattura = `**/api/invoice/${scelta.anno}/${scelta.mese}/${scelta.clienteId}`;
  await page.route(percorsoFattura, async (route) => {
    if (route.request().method() !== 'GET') return route.continue();
    const risposta = await route.fetch();
    const corpo = await risposta.json();
    await route.fulfill({ response: risposta, json: { ...corpo, invii: [{ dataInvio: new Date().toISOString() }] } });
  });
  const invii = [];
  const ascolta = (r) => { if (/\/invia-pec$/.test(r.url()) && r.method() === 'POST') invii.push(r.url()); };
  page.on('request', ascolta);
  try {
    await ui.vai(`/fattura?anno=${scelta.anno}&mese=${scelta.mese}&cliente=${scelta.clienteId}`);
    await tappa(page, 'Emetti');
    await pulsante(page, /Invia PEC a SDI/).first().click();
    const dialogo = page.getByRole('alertdialog', { name: 'Fattura già inviata' });
    await dialogo.waitFor({ state: 'visible' });
    await dialogo.getByRole('button', { name: 'Annulla' }).click();
    await dialogo.waitFor({ state: 'hidden' });
    assert.equal(invii.length, 0);
  } finally {
    page.off('request', ascolta);
    await page.unroute(percorsoFattura);
  }
  ui.verificaNessunErrore();
});

test('percorso completo del mese: genera, invio annullato e poi confermato con doppio clic (un solo invio), abbandono e ritorno', async (prova) => {
  const { page } = ui;
  const v = { anno: ANNO, mese: 2, clienteId: CLI.rivalsa }; // mese con ore e senza fattura
  const percorso = `/fattura?anno=${v.anno}&mese=${v.mese}&cliente=${v.clienteId}`;
  // Nessuna PEC vera: l'invio risponde qui, un po' dopo, così il secondo clic arriva a invio in corso.
  let invii = 0;
  await page.route('**/invia-pec', async (route) => {
    invii += 1;
    await new Promise((ok) => setTimeout(ok, 500));
    await route.fulfill({ json: { inviato: true } });
  });
  prova.after(() => page.unroute('**/invia-pec'));
  await ui.vai(percorso);
  await page.getByRole('tab', { name: /Prepara/ }).waitFor();
  await pulsante(page, 'Avanti: Emetti').click();
  await pulsante(page, /^Genera fattura/).click();
  await pulsante(page, /^Rigenera fattura/).waitFor();
  const numero = (await ui.amb.api('GET', `/api/invoice/${v.anno}/${v.mese}/${v.clienteId}`)).corpo.numero;
  assert.ok(numero);

  // Abbandono a metà: si va altrove e si torna, la fattura generata c'è e nulla è partito.
  await dalMenu(page, /Clienti/);
  await ui.vai(percorso);
  await tappa(page, 'Emetti');
  await pulsante(page, /^Rigenera fattura/).waitFor();

  const invia = pulsante(page, 'Invia PEC a SDI');
  const conferma = page.getByRole('alertdialog', { name: 'Invia allo SDI' });
  await invia.click();
  await conferma.getByRole('button', { name: 'Annulla' }).click();
  await conferma.waitFor({ state: 'hidden' });
  assert.equal(invii, 0, 'conferma annullata: nessun invio');

  await invia.dblclick();
  await conferma.waitFor();
  assert.equal(await conferma.count(), 1, 'una sola domanda');
  await conferma.getByRole('button', { name: 'Invia', exact: true }).dblclick();
  await page.getByText('Inviata con successo').waitFor();
  assert.equal(invii, 1, 'un solo invio');

  await tappa(page, 'Incassa');
  assert.equal(await pulsante(page, /Registra incasso in BTC/).isDisabled(), false);
  ui.verificaNessunErrore();
});

// Simulazione utente: pagine F24 e Bitcoin con le funzioni delle vecchie tab della dashboard,
// righe di sintesi in dashboard e vecchi indirizzi ?tab=.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { avviaUi, pulsante, campo } from './ui.js';

let ui;
before(async () => { ui = await avviaUi(); });
after(async () => { await ui.chiudi(); });

const crediti = async () => (await ui.amb.api('GET', '/api/forfettario/crediti/residui')).corpo;
const togliCrediti = async () => {
  for (const c of await crediti()) if (/^999[5-8]$/.test(c.codice)) await ui.amb.api('DELETE', `/api/forfettario/crediti/${c.id}`);
};
const carta = (titolo) => ui.page.locator('.card', { has: ui.page.getByRole('heading', { name: titolo, exact: true }) });

test('vecchi indirizzi ?tab=: ognuno porta alla sua pagina', async () => {
  const { page } = ui;
  for (const [tab, percorso, titolo] of [['bitcoin', '/bitcoin', 'Bitcoin'], ['f24', '/versamenti-f24', 'F24'], ['dashboard', '/dashboard', 'Dashboard forfettario'], ['regole', '/impostazioni', null], ['ai', '/dashboard', 'Dashboard forfettario']]) {
    await ui.vai(`/dashboard?tab=${tab}`);
    await page.waitForURL((u) => u.pathname === percorso);
    if (titolo) assert.equal(await page.locator('h1').first().innerText(), titolo, `tab=${tab}`);
    if (['bitcoin', 'f24'].includes(tab)) assert.equal(new URL(page.url()).searchParams.has('tab'), false);
  }
  ui.verificaNessunErrore();
});

test('dashboard: righe di sintesi F24 e Bitcoin con «Apri»', async () => {
  const { page } = ui;
  await ui.vai('/dashboard');
  await page.getByText(/^F24 · prossima scadenza \d/).waitFor();
  await page.getByText(/^Bitcoin · (Nessun incasso BTC|.*€.*incassati nel \d{4})$/).waitFor();
  await page.getByRole('link', { name: 'Apri F24' }).click();
  await page.waitForURL((u) => u.pathname === '/versamenti-f24');
  await page.getByRole('heading', { name: 'Versamenti stimati F24', exact: true }).waitFor();
  await ui.vai('/dashboard');
  await page.getByRole('link', { name: 'Apri Bitcoin' }).click();
  await page.waitForURL((u) => u.pathname === '/bitcoin');
  await page.getByRole('heading', { name: 'Quadro RW', exact: true }).waitFor();
  ui.verificaNessunErrore();
});

test('F24: download fermo finché «Ho verificato gli importi», rateizzazione, bollo e PDF quadro LM', async () => {
  const { page } = ui;
  await ui.vai('/versamenti-f24');
  const stimati = carta('Versamenti stimati F24');
  const scarica = stimati.getByRole('button', { name: 'Scarica F24 (precompilato)' }).first();
  await scarica.waitFor();
  assert.equal(await scarica.isDisabled(), true);
  assert.match(await scarica.getAttribute('title'), /Ho verificato gli importi/);
  await stimati.getByText('Ho verificato gli importi').first().click();
  assert.equal(await scarica.isEnabled(), true);
  // La prima scadenza ha la maggiorazione: due PDF, scelti in modo esplicito.
  const conMaggiorazione = stimati.getByRole('button', { name: 'Scarica F24 con maggiorazione' }).first();
  assert.equal(await conMaggiorazione.isEnabled(), true);
  for (const [bottone, query] of [[scarica, ''], [conMaggiorazione, '?maggiorazione=1']]) {
    const richiesta = page.context().waitForEvent('request', (r) => r.url().includes('/f24/0/pdf'));
    const [finestra] = await Promise.all([page.waitForEvent('popup'), bottone.click()]);
    assert.equal(new URL((await richiesta).url()).search, query);
    await finestra.close();
  }
  // Novembre non ha maggiorazione: il pulsante c'è, spento, con il motivo scritto anche dopo la verifica.
  const novembre = stimati.locator('.f24-tl-item').nth(1);
  await novembre.locator('.f24-tl-head').click();
  await novembre.getByText('Ho verificato gli importi').click();
  const spento = novembre.getByRole('button', { name: 'Scarica F24 con maggiorazione' });
  assert.equal(await spento.isDisabled(), true);
  assert.equal(await spento.getAttribute('title'), 'Questa scadenza non prevede maggiorazione');
  await novembre.getByText('Questa scadenza non prevede maggiorazione.').waitFor();
  assert.equal(await novembre.getByRole('button', { name: 'Scarica F24 (precompilato)' }).isEnabled(), true);

  const { corpo } = await ui.amb.api('GET', '/api/forfettario/versamenti-stimati?anno=2026');
  const max = corpo._dettagli?.maxRate ?? 1;
  const rate = page.locator('#rate-saldo');
  if (max > 1) {
    const nuovo = corpo._dettagli.nRate === 2 ? 1 : 2;
    await rate.click();
    await page.getByRole('option', { name: nuovo === 1 ? /^1 rata/ : '2 rate' }).click();
    await pulsante(page, 'OK').click();
    await page.waitForTimeout(900);
    assert.equal((await ui.amb.api('GET', '/api/forfettario/versamenti-stimati?anno=2026')).corpo._dettagli.nRate, nuovo);
    // importi ricaricati: la verifica va rifatta
    assert.equal(await scarica.isDisabled(), true);
  } else {
    assert.equal(await rate.isDisabled(), true);
  }
  await carta('Bollo trimestrale').waitFor();
  const lm = page.getByRole('link', { name: 'Scarica PDF quadro LM' });
  assert.match(await lm.getAttribute('href'), /2026/);
  // Intestazione del prospetto: il modello è quello dell'anno successivo al periodo d'imposta.
  assert.match(await page.locator('.pd-periodo').textContent(), /Redditi PF 2027 · Periodo d'imposta 2026/);
  await page.getByText(/I righi sono verificati sul modello Redditi PF 2026/).waitFor();
  assert.equal(await lm.getAttribute('target'), '_blank');
  ui.verificaNessunErrore();
});

test('F24: credito, annulla con Esc / pulsante / clic fuori, poi inserimento ed eliminazione', async () => {
  const { page } = ui;
  await ui.vai('/versamenti-f24');
  const prima = (await crediti()).length;
  const modulo = page.getByRole('dialog', { name: 'Aggiungi credito' });
  for (const chiudi of [() => page.keyboard.press('Escape'), () => modulo.getByRole('button', { name: 'Annulla' }).click(), () => page.mouse.click(5, 5)]) {
    await pulsante(page, 'Aggiungi credito').click();
    await modulo.waitFor();
    await chiudi();
    await modulo.waitFor({ state: 'detached' });
  }
  assert.equal((await crediti()).length, prima);

  await pulsante(page, 'Aggiungi credito').click();
  await campo(page, 'Codice tributo').fill('9999');
  await campo(page, 'Importo (€)').fill('45.5');
  await modulo.getByRole('button', { name: 'Aggiungi', exact: true }).click();
  await modulo.waitFor({ state: 'detached' });
  const riga = carta('Crediti compensabili F24').locator('tr', { hasText: '9999' });
  await riga.waitFor();
  assert.equal((await crediti()).length, prima + 1);

  await riga.getByRole('button', { name: 'Elimina credito' }).click();
  await page.getByRole('alertdialog').getByRole('button', { name: 'Annulla' }).click();
  assert.equal((await crediti()).length, prima + 1);
  await riga.getByRole('button', { name: 'Elimina credito' }).click();
  await page.getByRole('alertdialog').getByRole('button', { name: 'Elimina' }).click();
  await riga.waitFor({ state: 'detached' });
  assert.equal((await crediti()).length, prima);
  ui.verificaNessunErrore();
});

test('F24: errori di salvataggio visibili dove si sta lavorando; consenso AI chiudibile con Esc senza invii', async (t) => {
  const { page } = ui;
  await ui.vai('/versamenti-f24');
  t.after(togliCrediti);
  const guasto = (status, json) => (route) => (route.request().method() === 'GET' ? route.fallback() : route.fulfill({ status, json }));
  t.after(() => page.unrouteAll({ behavior: 'wait' }));

  await page.route('**/api/forfettario/crediti**', guasto(503, { errore: 'credito di prova non salvato' }));
  await pulsante(page, 'Aggiungi credito').click();
  const modulo = page.getByRole('dialog', { name: 'Aggiungi credito' });
  await campo(page, 'Codice tributo').fill('9998');
  await campo(page, 'Importo (€)').fill('1');
  await modulo.getByRole('button', { name: 'Aggiungi', exact: true }).click();
  await modulo.getByText('credito di prova non salvato').waitFor();
  await page.keyboard.press('Escape');
  await page.unrouteAll({ behavior: 'wait' });

  await page.route('**/api/forfettario/versamenti**', guasto(503, { errore: 'eliminazione di prova non riuscita' }));
  await page.getByRole('button', { name: 'Elimina versamento' }).first().click();
  await page.getByRole('alertdialog').getByRole('button', { name: 'Elimina' }).click();
  await page.getByText('Errore: eliminazione di prova non riuscita').waitFor();
  await page.unrouteAll({ behavior: 'wait' });

  // Un credito serve per abilitare il suggerimento.
  const creato = await ui.amb.api('POST', '/api/forfettario/crediti', { sezione: 'erario', codice: '9997', annoRiferimento: 2025, importo: 1 });
  assert.ok(creato.stato < 300, creato.testo?.slice(0, 200));
  let invii = 0;
  await page.route('**/suggeri**', (route) => { invii += 1; return route.fulfill({ status: 409, json: { errore: 'serve il consenso', codice: 'AUTORIZZAZIONE_RICHIESTA' } }); });
  await ui.vai('/versamenti-f24');
  await pulsante(page, 'Suggerisci ordine con AI').click();
  const consenso = page.getByRole('alertdialog', { name: "Inviare i dati all'AI?" });
  await consenso.waitFor();
  await page.keyboard.press('Escape');
  await consenso.waitFor({ state: 'hidden' });
  assert.equal(invii, 1);

  // Clic fuori: nessun altro invio. «Sì, questa volta»: la richiesta porta il consenso.
  await pulsante(page, 'Suggerisci ordine con AI').click();
  await consenso.waitFor();
  await page.mouse.click(5, 5);
  await consenso.waitFor({ state: 'hidden' });
  assert.equal(invii, 2);
  await pulsante(page, 'Suggerisci ordine con AI').click();
  await consenso.waitFor();
  const conConsenso = page.waitForRequest((r) => r.url().includes('suggerisci-ordine') && r.postDataJSON()?.conferma === true);
  await consenso.getByRole('button', { name: 'Sì, questa volta' }).click();
  await conConsenso;
  await consenso.waitFor();
  await page.keyboard.press('Escape');
  // 503 e 409 sono i guasti voluti (già tra gli errori di console attesi): qualunque altro errore fa fallire il test.
  ui.verificaNessunErrore();
});

test('F24: stime e bollo che non si caricano mostrano l\'errore, non «Caricamento…» per sempre', async (t) => {
  const { page } = ui;
  t.after(() => page.unrouteAll({ behavior: 'wait' }));
  await page.route(/versamenti-stimati|bollo|crediti\/residui/, (route) => (route.request().url().includes('/api/') ? route.fulfill({ status: 503, json: { errore: 'caricamento di prova non riuscito' } }) : route.fallback()));
  await ui.vai('/versamenti-f24');
  await page.getByRole('alert').filter({ hasText: 'caricamento di prova non riuscito' }).nth(2).waitFor();
  assert.equal(await page.getByText('Nessun credito registrato.').count(), 0);
  assert.equal(await page.getByRole('button', { name: /Scarica F24/ }).count(), 0);
  ui.verificaNessunErrore();
});

test('F24: una risposta in ritardo non sostituisce le stime più recenti', async (t) => {
  const { page } = ui;
  await ui.vai('/versamenti-f24');
  let lascia;
  const attesa = new Promise((ok) => { lascia = ok; });
  let richieste = 0;
  t.after(async () => { lascia(); await page.unrouteAll({ behavior: 'wait' }); await togliCrediti(); });
  // La prima ricarica risponde tardi e con un errore: la seconda, riuscita, deve restare a video.
  await page.route('**/api/forfettario/versamenti-stimati**', async (route) => {
    if (++richieste > 1) return route.fallback();
    await attesa;
    return route.fulfill({ status: 503, json: { errore: 'risposta superata' } });
  });
  const aggiungi = async (codice) => {
    await pulsante(page, 'Aggiungi credito').click();
    await campo(page, 'Codice tributo').fill(codice);
    await campo(page, 'Importo (€)').fill('1');
    await page.getByRole('dialog', { name: 'Aggiungi credito' }).getByRole('button', { name: 'Aggiungi', exact: true }).click();
  };
  await aggiungi('9996');
  await page.waitForTimeout(300);
  await aggiungi('9995');
  await page.waitForTimeout(800);
  lascia();
  await page.waitForTimeout(500);
  assert.ok(richieste >= 2);
  assert.equal(await page.getByText('risposta superata').count(), 0);
  // Le stime della richiesta più recente sono davvero a video.
  const stime = carta('Versamenti stimati F24');
  await stime.getByText('Rateizza saldo').waitFor();
  assert.equal(await stime.getByRole('alert').count(), 0);
  assert.equal(await stime.getByText('Caricamento…').count(), 0);
  ui.verificaNessunErrore();
});

test('Bitcoin: se i dati dell\'anno non si caricano resta solo l\'errore, mai «Caricamento…» o dati di prima', async (t) => {
  const { page } = ui;
  t.after(() => page.unrouteAll({ behavior: 'wait' }));
  await ui.vai('/bitcoin');
  await carta('Quadro RW').waitFor();
  await page.route('**/api/forfettario/dashboard**', (route) => route.fulfill({ status: 503, json: { errore: 'anno di prova non disponibile' } }));
  // Si sceglie un altro anno: le card del precedente spariscono subito.
  await page.getByRole('button', { name: 'Anno' }).click();
  await page.getByRole('dialog').getByText('2025', { exact: true }).click();
  const ok = page.getByRole('dialog').getByRole('button', { name: 'OK' });
  if (await ok.count()) await ok.click();
  await page.getByText('Errore: anno di prova non disponibile').waitFor();
  assert.equal(await carta('Quadro RW').count(), 0);
  assert.equal(await page.getByText('Verifico cambio attuale…').count(), 0);
  ui.verificaNessunErrore();
});

test('Bitcoin: prezzo al 31/12 salvato; un movimento nuovo aggiorna le card', async (t) => {
  const { page } = ui;
  const rw = async () => (await ui.amb.api('GET', '/api/forfettario/btc/rw?anno=2026')).corpo;
  let letture = 0;
  const conta = (r) => { if (r.url().includes('/api/forfettario/btc/rw')) letture += 1; };
  page.on('request', conta);
  t.after(() => page.off('request', conta));
  await ui.vai('/bitcoin');
  const prezzo = page.locator('#prezzo-1231');
  await prezzo.fill('91000');
  await carta('Quadro RW').locator('.field', { has: prezzo }).getByRole('button', { name: 'Salva', exact: true }).click();
  await page.waitForTimeout(900);
  assert.equal((await rw()).ivca.valoreMercato, 91000);

  const detenuti = carta('Valore BTC detenuti');
  const primaSat = (await rw()).saldo.satoshi;
  await pulsante(page, 'Aggiungi ingresso manuale').click();
  const modulo = page.getByRole('dialog', { name: 'Aggiungi ingresso manuale' });
  await modulo.locator('.date-field').first().click();
  await page.locator('.cal-box .cal-giorno', { hasText: /^1$/ }).first().click();
  await page.locator('.cal-box').last().getByRole('button', { name: 'OK' }).click();
  await page.locator('#reg-btc').fill('0.5');
  await page.locator('#reg-euro').fill('1000');
  const lettureprima = letture;
  const riletto = page.waitForRequest((r) => r.url().includes('/api/forfettario/btc/rw'));
  await modulo.locator('button[type=submit]').click();
  await modulo.waitFor({ state: 'detached' });
  await riletto; // le card fiscali si ricaricano dopo il movimento
  assert.ok(letture > lettureprima);
  const atteso = ((primaSat + 50000000) / 1e8).toFixed(8);
  await detenuti.getByText(`${atteso} BTC detenuti`).waitFor();
  ui.verificaNessunErrore();
});

test('Bitcoin: Invio con campo vuoto o non numerico non salva; doppio Invio salva una volta', async (t) => {
  const { page } = ui;
  let invii = 0;
  let lascia;
  const attesa = new Promise((ok) => { lascia = ok; });
  t.after(async () => { lascia(); await page.unrouteAll({ behavior: 'wait' }); });
  await page.route('**/api/forfettario/btc/rw/valore-mercato', async (route) => { invii += 1; await attesa; await route.fallback(); });
  await ui.vai('/bitcoin');
  const prezzo = page.locator('#prezzo-1231');
  const salva = carta('Quadro RW').locator('.field', { has: prezzo }).getByRole('button', { name: /Salva/ });
  for (const valore of ['', 'abc', '0', '-5']) {
    await prezzo.fill(valore);
    await prezzo.press('Enter');
    assert.equal(await salva.isDisabled(), true, `«${valore}»`);
  }
  await page.waitForTimeout(300);
  assert.equal(invii, 0);
  await prezzo.fill('92.000,5'); // separatore delle migliaia
  await prezzo.press('Enter');
  await prezzo.press('Enter');
  await page.waitForTimeout(300);
  assert.equal(invii, 1);
  const salvato = page.waitForResponse((r) => r.url().includes('valore-mercato') && r.ok());
  lascia();
  await salvato;
  assert.equal((await ui.amb.api('GET', '/api/forfettario/btc/rw?anno=2026')).corpo.ivca.valoreMercato, 92000.5);
  ui.verificaNessunErrore();
});

test('Bitcoin: cambiando anno mentre si salva l\'exchange, i prezzi automatici seguono l\'anno di partenza', async (t) => {
  const { page } = ui;
  let lascia;
  const attesa = new Promise((ok) => { lascia = ok; });
  t.after(async () => { lascia(); await page.unrouteAll({ behavior: 'wait' }); });
  const salvati = [];
  // Riepilogo con un exchange scelto tra i noti e prezzi: inizio automatico, fine inserito a mano.
  await page.route(/\/api\/forfettario\/btc\/rw\?anno=/, async (route) => {
    const dati = await (await route.fetch()).json();
    dati.exchange = { ...dati.exchange, noti: ['kraken'], supportati: ['kraken'] };
    dati.prezzi = { inizio: { valore: 1, manuale: false, fonte: 'x' }, fine: { valore: 2, manuale: true } };
    await route.fulfill({ json: dati });
  });
  await page.route('**/api/forfettario/btc/rw/exchange-riferimento', async (route) => { await attesa; await route.fulfill({ json: { exchangeRiferimento: 'kraken' } }); });
  await page.route('**/api/forfettario/btc/rw/prezzo-storico**', (route) => route.fulfill({ json: { prezzoEurBtc: 3, fonte: 'prova' } }));
  await page.route('**/api/forfettario/btc/rw/valore-mercato', (route) => { salvati.push(route.request().postDataJSON().anno); return route.fulfill({ json: {} }); });
  const scegli = async (bottone, testo) => {
    await bottone.click();
    await page.getByRole('dialog').getByText(testo, { exact: true }).click();
    const ok = page.getByRole('dialog').getByRole('button', { name: 'OK' });
    if (await ok.count()) await ok.click();
  };
  await ui.vai('/bitcoin');
  await scegli(carta('Quadro RW').locator('.field', { hasText: 'Exchange di riferimento' }).getByRole('button').first(), 'Kraken');
  await scegli(page.getByRole('button', { name: 'Anno' }), '2025');
  await page.waitForLoadState('networkidle');
  salvati.length = 0;
  const salvataggio = page.waitForResponse((r) => r.url().includes('valore-mercato'));
  const ricarica = page.waitForResponse((r) => r.url().includes('/btc/rw?anno=2025'));
  lascia();
  await salvataggio;
  await ricarica;
  await page.waitForLoadState('networkidle');
  assert.deepEqual(salvati, [2025], 'solo il prezzo automatico dell\'anno di partenza (inizio 2026 = 31/12/2025)');
  ui.verificaNessunErrore();
});

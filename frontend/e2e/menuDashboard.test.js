// Simulazione utente: menu raggruppato e dashboard più leggera.
import { test, before, beforeEach, after } from 'node:test';
import assert from 'node:assert/strict';
import { avviaUi } from './ui.js';

let ui;
before(async () => { ui = await avviaUi(); });
// Ogni test parte da uno stato pulito del browser: l'ordine di esecuzione non conta.
beforeEach(async () => {
  await ui.page.goto(ui.base + '/dashboard');
  await ui.page.evaluate(() => { for (const k of Object.keys(localStorage)) if (k.startsWith('dashboard') || k === 'menuCompresso') localStorage.removeItem(k); });
});
after(async () => { await ui.chiudi(); });

const ordineCard = (page, titolo) => page.locator('.card', { has: page.getByRole('heading', { name: titolo, exact: true }) }).first().evaluate((el) => Number(el.style.order));

test('menu: voci raggruppate per Lavoro del mese, Fisco e Sistema, nell\'ordine previsto', async () => {
  const { page } = ui;
  await ui.vai('/dashboard');
  const nav = page.locator('.sidebar .nav');
  await nav.getByText('Lavoro del mese', { exact: true }).waitFor();
  const voci = await nav.locator('.nav-gruppo, .nav-sezione > a').allInnerTexts();
  const norm = voci.map((t) => t.replace(/\s+/g, ' ').trim().toLowerCase());
  const posizione = (testo) => norm.findIndex((t) => t.includes(testo.toLowerCase()));
  // Senza cliente «solo fatture» il Timesheet c'è; i gruppi hanno un nome accessibile.
  for (const nome of ['Lavoro del mese', 'Fisco', 'Sistema']) await page.getByRole('group', { name: nome }).waitFor();
  const ordine = ['Lavoro del mese', 'Dashboard', 'Timesheet', 'Fatture', 'Clienti', 'Fisco', 'F24', 'Bitcoin', 'Cronologia', 'Sistema', 'Impostazioni'].map(posizione);
  assert.ok(ordine.every((p) => p >= 0), `voci mancanti: ${norm.join(' | ')}`);
  assert.deepEqual(ordine, [...ordine].sort((a, b) => a - b), `ordine del menu: ${norm.join(' | ')}`);
  ui.verificaNessunErrore();
});

test('dashboard: il riepilogo sta solo in Dashboard; le note si aprono a richiesta', async () => {
  const { page } = ui;
  await ui.vai('/dashboard');
  await page.getByText('Ricavi cumulati', { exact: true }).waitFor();
  const nota = page.getByRole('button', { name: /Come sono calcolate le stime/ });
  await nota.waitFor();
  assert.equal(await page.getByText('metodo storico').first().isVisible(), false, 'la nota è chiusa');
  await nota.click();
  await page.getByText('metodo storico').first().waitFor({ state: 'visible' });
  await page.getByRole('link', { name: 'Apri Bitcoin' }).click();
  await page.waitForURL((u) => u.pathname === '/bitcoin');
  await page.getByText('Ricavi cumulati', { exact: true }).waitFor({ state: 'detached' });
  ui.verificaNessunErrore();
});

test('dashboard: ordine predefinito con Da fare e Fatture da incassare in testa; la soglia per competenza è un dettaglio', async () => {
  const { page } = ui;
  await page.evaluate(() => { for (const k of Object.keys(localStorage)) if (k.startsWith('dashboardOrdine')) localStorage.removeItem(k); });
  await ui.vai('/dashboard');
  await page.getByRole('heading', { name: 'Da fare', exact: true }).waitFor();
  const [daFare, incassare, cassa, competenza] = await Promise.all(['Da fare', 'Fatture da incassare', 'Soglia forfettario (cassa)', 'Soglia forfettario (competenza)'].map((t) => ordineCard(page, t)));
  assert.ok(daFare < incassare && incassare < cassa && cassa < competenza, `ordine: ${[daFare, incassare, cassa, competenza]}`);
  // Il testo con gli avvisi di soglia resta sempre visibile; il grafico si apre a richiesta.
  await page.getByText(/Soglia annua:/).first().waitFor();
  const grafico = page.locator('.card', { has: page.getByRole('heading', { name: 'Soglia forfettario (competenza)', exact: true }) }).locator('svg').first();
  assert.equal(await grafico.count(), 0, 'il grafico per competenza è chiuso');
  await page.getByRole('button', { name: 'Mostra dettaglio' }).click();
  await grafico.waitFor();
  ui.verificaNessunErrore();
});

test('ordine delle card: un ordine salvato con il vecchio predefinito si azzera una volta; un ordine nuovo poi resta', async () => {
  const { page } = ui;
  const vecchio = ['da-fare', 'soglia-cassa', 'accantonamento', 'soglia-competenza', 'composizione', 'andamento', 'scadenze-fiscali', 'fatture-da-incassare'];
  await ui.vai('/dashboard');
  await page.evaluate((v) => {
    localStorage.setItem('dashboardOrdineCard', JSON.stringify(v.slice().reverse()));
    localStorage.setItem('dashboardOrdineCardBase', v.join());
    localStorage.setItem('dashboardTab', 'Dashboard');
  }, vecchio);
  await page.reload();
  await page.getByRole('heading', { name: 'Da fare', exact: true }).waitFor();
  const [daFare, incassare] = await Promise.all(['Da fare', 'Fatture da incassare'].map((t) => ordineCard(page, t)));
  assert.ok(daFare < incassare && daFare === 0, 'il vecchio ordine salvato è sostituito dal nuovo predefinito');
  // Un ordine scelto dall'utente (tastiera: Alt+freccia sulla maniglia della card) resta dopo il ricaricamento.
  await page.locator('.card', { has: page.getByRole('heading', { name: 'Fatture da incassare', exact: true }) }).first().getByLabel('Sposta card').focus();
  await page.keyboard.press('Alt+ArrowUp');
  await page.waitForFunction(() => localStorage.getItem('dashboardOrdineCardBase'));
  await page.reload();
  await page.getByRole('heading', { name: 'Da fare', exact: true }).waitFor();
  assert.equal(await ordineCard(page, 'Fatture da incassare'), 0, 'l\'ordine personalizzato sopravvive al ricaricamento');
  await page.evaluate(() => { localStorage.removeItem('dashboardOrdineCard'); localStorage.removeItem('dashboardOrdineCardBase'); });
  ui.verificaNessunErrore();
});

test('menu compresso: i titoli dei gruppi spariscono, restano le icone', async () => {
  const { page } = ui;
  await ui.vai('/dashboard');
  const titolo = page.locator('.sidebar .nav-gruppo').first();
  await titolo.waitFor({ state: 'visible' });
  await page.getByRole('button', { name: 'Comprimi menu' }).click();
  await page.mouse.move(900, 500); // fuori dal menu: compresso davvero
  await titolo.waitFor({ state: 'hidden' });
  assert.ok(await page.locator('.sidebar .nav-ico').first().isVisible());
  await page.getByRole('button', { name: 'Espandi menu' }).click();
  await titolo.waitFor({ state: 'visible' });
  ui.verificaNessunErrore();
});

test('finestra stretta (820 px): nessuna card esce dal bordo e le righe di «Per iniziare» restano leggibili', async (t) => {
  const { page } = ui;
  await page.setViewportSize({ width: 820, height: 900 });
  t.after(() => page.setViewportSize({ width: 1280, height: 900 }));
  await ui.vai('/dashboard');
  await page.getByRole('heading', { name: 'Fatture da incassare' }).waitFor();
  await page.locator('.tabella-incasso').waitFor();
  await page.locator('.per-iniziare-testo').first().waitFor();
  assert.equal(await page.locator('.contenuto').evaluate((c) => c.scrollWidth - c.clientWidth), 0, 'scorrimento orizzontale della pagina');
  assert.deepEqual(await page.locator('.griglia-card .card-body').evaluateAll((els) => els.filter((e) => e.scrollWidth > e.clientWidth + 1).map((e) => e.textContent.slice(0, 40))), []);
  const testi = await page.locator('.per-iniziare-testo').evaluateAll((els) => els.map((e) => e.clientWidth));
  assert.ok(Math.min(...testi) >= 200, `testo di «Per iniziare» schiacciato: ${testi}`);
  ui.verificaNessunErrore();
});

test('«Fatture da incassare»: «parziale, residuo» va a capo sotto il numero, su una sola riga', async () => {
  const { page } = ui;
  await ui.vai('/dashboard');
  const riga = page.locator('.riga-fattura-aperta', { has: page.locator('.badge-parziale') }).first();
  await riga.waitFor();
  const [numero, badge] = await Promise.all([riga.locator(':scope > span').first(), riga.locator('.badge-parziale')].map((l) => l.boundingBox()));
  assert.ok(badge.y >= numero.y + numero.height - 1, 'il badge sta sotto il numero');
  // Numero, badge e date partono tutti dallo stesso bordo sinistro.
  const sinistre = await riga.locator(':scope > span').evaluateAll((els) => els.map((e) => e.getBoundingClientRect().left));
  assert.ok(sinistre.length >= 3);
  assert.equal(new Set(sinistre).size, 1, sinistre.join(' '));
  assert.equal(await riga.locator('.badge-parziale').evaluate((e) => e.getClientRects().length), 1);
  ui.verificaNessunErrore();
});

test('impaginazione omogenea: riquadri a tutta riga, stessa distanza tra le card, nessun segnaposto vuoto', async () => {
  const { page } = ui;
  await ui.vai('/versamenti-f24');
  await page.locator('.griglia-card .card').first().waitFor();
  const bordi = await page.locator('.summary-row').evaluate((r) => [r.getBoundingClientRect().right, r.lastElementChild.getBoundingClientRect().right]);
  assert.ok(Math.abs(bordi[0] - bordi[1]) < 1, `l'ultimo riquadro arriva al bordo: ${bordi}`);
  assert.deepEqual(await page.locator('.griglia-card > .card').evaluateAll((els) => [...new Set(els.map((e) => getComputedStyle(e).marginBottom))]), ['0px']);
  await ui.vai('/impostazioni');
  await page.getByRole('button', { name: 'Salva', exact: true }).waitFor();
  assert.equal(await page.locator('.badge-mono:visible:empty').count(), 0);
  ui.verificaNessunErrore();
});

test('finestra stretta (820 px): in F24, Bitcoin e Timesheet nulla esce dal bordo o resta tagliato', async (t) => {
  const { page } = ui;
  await page.setViewportSize({ width: 820, height: 900 });
  t.after(() => page.setViewportSize({ width: 1280, height: 900 }));
  for (const [percorso, pronto] of [['/versamenti-f24', '.griglia-card .card'], ['/bitcoin', '.griglia-card .card'], ['/timesheet', '.griglia-scorrevole table']]) {
    await ui.vai(percorso);
    await page.locator(pronto).first().waitFor();
    assert.equal(await page.locator('.contenuto').evaluate((c) => c.scrollWidth - c.clientWidth), 0, `${percorso}: scorrimento orizzontale della pagina`);
    const tagliate = await page.locator('.card-body:not(.griglia-scorrevole)').evaluateAll((els) => els.filter((e) => e.scrollWidth > e.clientWidth + 1).map((e) => e.textContent.slice(0, 40)));
    assert.deepEqual(tagliate, [], percorso);
  }
  assert.equal(await page.locator('.griglia-scorrevole').evaluate((e) => getComputedStyle(e).overflowX), 'auto');
  ui.verificaNessunErrore();
});

test('testi e card senza ripetizioni: regole F24, anteprima fattura leggibile, titoli unici, nessuna card a mezza riga da sola', async (t) => {
  const { page } = ui;
  t.after(() => page.setViewportSize({ width: 1280, height: 900 }));
  const mezzaRiga = () => page.locator('.griglia-card').first().evaluate((g) => {
    const righe = new Map();
    for (const c of g.children) { const r = c.getBoundingClientRect(); righe.set(Math.round(r.top), (righe.get(Math.round(r.top)) || 0) + r.width); }
    return [...righe.values()].filter((w) => w < g.clientWidth * 0.9).length;
  });
  await page.setViewportSize({ width: 1440, height: 900 });
  await ui.vai('/versamenti-f24');
  await page.getByText(/Regole \d{4}/).first().waitFor();
  assert.equal(await page.getByText(/il non confermate/).count(), 0);
  await page.getByRole('heading', { name: 'Crediti compensabili F24' }).waitFor();
  assert.equal(await mezzaRiga(), 0, 'F24');
  await ui.vai('/bitcoin');
  await page.getByRole('heading', { name: /^Plusvalenze/ }).waitFor();
  await page.getByText('Controvalore in euro').waitFor();
  assert.equal(await page.getByText('Valore BTC detenuti', { exact: true }).count(), 1);
  assert.equal(await mezzaRiga(), 0, 'Bitcoin');
  await ui.vai('/impostazioni');
  await page.getByRole('button', { name: 'Salva', exact: true }).waitFor();
  assert.equal(await page.getByRole('heading', { name: 'Fornitore', exact: true }).count(), 1);
  await page.setViewportSize({ width: 820, height: 900 });
  await ui.vai('/fattura');
  await page.locator('.fattura-colonne > :last-child').waitFor();
  const [moduli, anteprima, tutto] = await page.locator('.fattura-colonne').evaluate((g) => [g.firstElementChild.getBoundingClientRect().bottom, g.lastElementChild.getBoundingClientRect(), g.clientWidth].map((x) => (typeof x === 'number' ? x : { top: x.top, width: x.width })));
  assert.ok(anteprima.top >= moduli, 'anteprima sotto i moduli');
  assert.ok(anteprima.width >= tutto * 0.9, `anteprima a tutta larghezza: ${anteprima.width}/${tutto}`);
  ui.verificaNessunErrore();
});

test('popup: il doppio clic su OK o Annulla non arriva alla pagina sotto; il clic dopo funziona', async () => {
  const { page } = ui;
  await ui.vai('/dashboard');
  // Conta i clic che raggiungono la pagina, fuori dai popup.
  await page.evaluate(() => { window.__sotto = 0; window.__conta = (e) => { if (!e.target.closest('.cal-overlay')) window.__sotto += 1; }; document.addEventListener('click', window.__conta); });
  const campo = page.locator('.page-head .select-field').first();
  for (const nome of ['OK', 'Annulla']) {
    await campo.click();
    const popup = page.locator('.lista-box');
    await popup.waitFor();
    await page.evaluate(() => { window.__sotto = 0; });
    await popup.getByRole('button', { name: nome, exact: true }).dblclick();
    await popup.waitFor({ state: 'detached' });
    assert.equal(await page.evaluate(() => window.__sotto), 0, `${nome}: il secondo clic ha premuto la pagina`);
  }
  await campo.click();
  await page.locator('.lista-box').waitFor();
  await page.keyboard.press('Escape');
  await page.evaluate(() => document.removeEventListener('click', window.__conta));
  ui.verificaNessunErrore();
});

test('pulsanti delle card: larghezza minima comune, stessa altezza, gruppi tutti uguali', async () => {
  const { page } = ui;
  await page.setViewportSize({ width: 1440, height: 900 });
  const misure = (selettore) => page.locator(selettore).evaluateAll((v) => v.map((b) => { const r = b.getBoundingClientRect(); return { testo: b.textContent.trim(), w: Math.round(r.width), h: Math.round(r.height) }; }).filter((m) => m.w));
  const colorati = '.main .card-body .btn:is(.btn-ok, .btn-blue, .btn-warn, .btn-ai, .btn-primary):not([role="tab"])';
  for (const [url, pronto, gruppo] of [['/dashboard', 'Per iniziare', null], ['/versamenti-f24', 'Crediti compensabili F24', '.azioni-crediti > .btn'], ['/bitcoin', 'Registro BTC', '.azioni.gruppo-pulsanti > .btn']]) {
    await ui.vai(url);
    await page.getByRole('heading', { name: new RegExp(`^${pronto}`) }).first().waitFor();
    if (gruppo) await page.locator(gruppo).first().waitFor();
    const tutti = await misure(colorati);
    assert.ok(tutti.length, url);
    assert.deepEqual(tutti.filter((m) => m.w < 144), [], `${url}: pulsanti stretti`);
    assert.deepEqual(tutti.filter((m) => m.h < 34 || m.h > 38), [], `${url}: altezze diverse`);
    if (gruppo) assert.equal(new Set((await misure(gruppo)).map((m) => m.w)).size, 1, `${url}: gruppo con larghezze diverse`);
  }
  ui.verificaNessunErrore();
});

test('gruppi di pulsanti: a ogni larghezza stanno nella card senza sovrapporsi', async (prova) => {
  const { page } = ui;
  prova.after(() => page.setViewportSize({ width: 1440, height: 900 }));
  for (const width of [820, 960, 1000, 1440]) {
    await page.setViewportSize({ width, height: 900 });
    for (const [url, gruppo] of [['/versamenti-f24', '.azioni-crediti'], ['/bitcoin', '.azioni.gruppo-pulsanti']]) {
      await ui.vai(url);
      await page.locator(`${gruppo} > .btn`).first().waitFor();
      const difetti = await page.locator(gruppo).evaluate((g) => {
        const box = g.getBoundingClientRect();
        const r = [...g.querySelectorAll(':scope > .btn')].map((b) => b.getBoundingClientRect());
        const fuori = r.some((a) => a.right > box.right + 1);
        const sopra = r.some((a, i) => r.some((b, j) => j > i && a.left < b.right - 1 && b.left < a.right - 1 && a.top < b.bottom - 1 && b.top < a.bottom - 1));
        return { fuori, sopra, larghezze: new Set(r.map((a) => Math.round(a.width))).size };
      });
      assert.deepEqual(difetti, { fuori: false, sopra: false, larghezze: 1 }, `${url} a ${width}`);
    }
  }
  ui.verificaNessunErrore();
});

test('selettore cliente: il nome resta allineato a sinistra', async () => {
  await ui.vai('/timesheet');
  const bottone = ui.page.locator('.cliente-switcher-bottone');
  await bottone.waitFor();
  assert.deepEqual(await bottone.evaluate((b) => [getComputedStyle(b).justifyContent, getComputedStyle(b).textAlign]), ['flex-start', 'left']);
  ui.verificaNessunErrore();
});

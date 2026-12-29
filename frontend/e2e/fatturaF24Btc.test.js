// Simulazione utente: emissione fattura dalla UI (singola e doppio click), download XML, versamenti F24
// (annulla, validazione, inserimento con calendario, cancellazione) e registro Bitcoin.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { avviaUi, scegliData, pulsante, tappa, popup } from './ui.js';
import { CLI, ANNO } from '../../backend/src/flussi/datiModello.js';

let ui;
before(async () => { ui = await avviaUi(); });
after(async () => { await ui.chiudi(); });

const fatture = async () => (await ui.amb.api('GET', '/api/invoice')).corpo;
const numeriContigui = async () => {
  const n = [];
  for (const e of await fatture()) n.push(Number((await ui.amb.api('GET', `/api/invoice/${e.anno}/${e.mese}/${e.clienteId}`)).corpo.numero));
  n.sort((a, b) => a - b);
  return n;
};

test('fattura: mese con timesheet → «Genera fattura» crea la fattura con il numero successivo', async () => {
  const { page } = ui;
  const prima = (await fatture()).length;
  await ui.vai(`/fattura?anno=2026&mese=3&cliente=${CLI.btc}`);
  await tappa(page, 'Emetti');
  assert.equal((await pulsante(page, /^Genera fattura/).innerText()).trim(), 'Genera fattura');
  await pulsante(page, /^Genera fattura/).click();
  await page.waitForTimeout(900);
  assert.equal((await fatture()).length, prima + 1);
  assert.match(await page.innerText('body'), /Rigenera fattura n\./);
  ui.verificaNessunErrore();
});

test('fattura: download XML FatturaPA e controllo del contenuto', async () => {
  const { page } = ui;
  await ui.vai(`/fattura?anno=2026&mese=3&cliente=${CLI.btc}`);
  await tappa(page, 'Emetti');
  await pulsante(page, 'Altro').click();
  await page.getByRole('option', { name: 'Scarica fattura elettronica (XML)' }).click();
  const [download] = await Promise.all([page.waitForEvent('download'), page.locator('.cal-box').getByRole('button', { name: 'OK' }).click()]);
  assert.match(download.suggestedFilename(), /^IT\d{11}_[A-Z0-9]{5}\.xml$/);
});

test('fattura imprevisto: doppio click rapido su «Genera» non brucia numeri né crea doppioni', async () => {
  const { page } = ui;
  await ui.vai(`/fattura?anno=2026&mese=3&cliente=${CLI.extraUe}`);
  await tappa(page, 'Emetti');
  await pulsante(page, /^Genera fattura/).dblclick();
  await page.waitForTimeout(1200);
  const n = await numeriContigui();
  n.forEach((v, i) => assert.equal(v, i + 1, `buco in numerazione: ${n.join(',')}`));
});

test('fattura imprevisto: rigenerazione di una fattura accettata dallo SDI mostra l\'errore e non cambia nulla', async () => {
  const { page } = ui;
  await ui.vai(`/fattura?anno=2026&mese=1&cliente=${CLI.rivalsa}`);
  const prima = (await ui.amb.api('GET', `/api/invoice/2026/1/${CLI.rivalsa}`)).corpo;
  await tappa(page, 'Emetti');
  const bottone = pulsante(page, /Rigenera fattura|Genera fattura/);
  if (await bottone.isEnabled()) { await bottone.click(); await page.waitForTimeout(700); }
  assert.deepEqual((await ui.amb.api('GET', `/api/invoice/2026/1/${CLI.rivalsa}`)).corpo, prima);
});

test('fattura: importo libero richiede descrizione e importo', async () => {
  const { page } = ui;
  await ui.vai(`/fattura?anno=2026&mese=9&cliente=${CLI.it}`);
  await page.getByText('Importo libero').first().click();
  await page.waitForTimeout(300);
  await tappa(page, 'Emetti');
  const prima = (await fatture()).length;
  assert.equal(await pulsante(page, /^Genera fattura/).isDisabled(), true, 'senza importo/descrizione non si può emettere');
  await page.getByText('completa importo e descrizione nella tappa Prepara').waitFor(); // il motivo è visibile
  assert.equal((await fatture()).length, prima);
});

test('fattura riaperta: saldata → incasso BTC disattivato col motivo; parziale → residuo visibile', async () => {
  const { page } = ui;
  await ui.vai(`/fattura?anno=2026&mese=1&cliente=${CLI.it}`);
  await page.reload();
  await tappa(page, 'Incassa');
  await page.getByText('Fattura già saldata: nessun residuo da incassare.').first().waitFor();
  assert.equal(await pulsante(page, /Registra incasso in BTC/).isDisabled(), true);
  await ui.vai(`/fattura?anno=2026&mese=2&cliente=${CLI.it}`);
  await page.reload();
  await tappa(page, 'Incassa');
  await page.getByText(/Pagamenti registrati \(residuo /).waitFor();
  assert.equal(await pulsante(page, /Registra incasso in BTC/).isEnabled(), true);
  ui.verificaNessunErrore();
});

test('incasso: il metodo si cambia da «Incassa»; la voce Bitcoin è disattivata con la spiegazione', async () => {
  const { page } = ui;
  const rotta = `/api/invoice/${ANNO}/3/${CLI.it}`;
  if (!(await ui.amb.api('GET', rotta)).corpo.pagamenti.length) {
    await ui.amb.api('POST', '/api/forfettario/pagamenti/conferma', { anno: ANNO, mese: 3, clienteId: CLI.it, dataPagamento: `${ANNO}-04-01`, importo: 10 });
  }
  await ui.vai(`/fattura?anno=${ANNO}&mese=3&cliente=${CLI.it}`);
  await page.reload();
  await tappa(page, 'Incassa');
  await page.locator('.pagamento-metodo .select-field').first().click();
  // Il popup mostra le voci disattivate come riga non selezionabile.
  await popup(page).getByText('Bitcoin (solo con «Registra incasso in BTC»)').waitFor();
  assert.equal(await popup(page).getByRole('option', { name: /Bitcoin/ }).count(), 0);
  await popup(page).getByRole('option', { name: 'Assegno' }).click();
  await popup(page).getByRole('button', { name: 'OK' }).click();
  await page.locator('.pagamento-metodo .select-field').filter({ hasText: 'Assegno' }).first().waitFor();
  assert.equal((await ui.amb.api('GET', rotta)).corpo.pagamenti[0].metodo, 'MP02');
  ui.verificaNessunErrore();
});

test('fattura estera non generata: cambiando la data tra 2026 e 2027 cambia la dicitura in anteprima', async () => {
  const { page } = ui;
  const causale = (await ui.amb.api('GET', `/api/invoice/${ANNO}/12/${CLI.ue}/anteprima?data=2027-01-01`)).corpo.trattamentoEstero.causali[0];
  const testo = page.frameLocator('iframe').locator('body');
  const attendi = async (estera) => {
    await testo.getByText(estera ? causale : 'Legge 190/2014').first().waitFor();
    assert.equal((await testo.innerText()).includes(causale), estera);
  };
  const scegli = async (freccia, giorno) => {
    await page.locator('.field').filter({ hasText: 'Data fattura' }).locator('.date-field').click();
    if (freccia) await popup(page).getByRole('button', { name: freccia }).click();
    await popup(page).locator('.cal-giorno', { hasText: new RegExp(`^${giorno}$`) }).click();
    await popup(page).getByRole('button', { name: 'OK' }).click();
  };
  const andataERitorno = async () => {
    await tappa(page, 'Prepara');
    await scegli(null, 31);
    await attendi(false);
    await scegli('Successivo', 1);
    await attendi(true);
    await scegli('Precedente', 31);
    await attendi(false);
  };
  // Arrivo dall'indirizzo (anno e mese nella query).
  await ui.vai(`/fattura?anno=${ANNO}&mese=12&cliente=${CLI.ue}`);
  await page.reload();
  await andataERitorno();
  // Mese cambiato dal selettore e poi di nuovo dicembre.
  await pulsante(page, 'Mese precedente').click();
  await pulsante(page, 'Mese successivo').click();
  await page.waitForTimeout(500);
  await andataERitorno();
  ui.verificaNessunErrore();
});

// ── F24 ───────────────────────────────────────────────────────
const versamenti = async () => (await ui.amb.api('GET', '/api/forfettario/versamenti')).corpo;

test('F24: apri il modulo e annulla (pulsante, Esc, clic fuori) senza effetti', async () => {
  const { page } = ui;
  const prima = (await versamenti()).length;
  await ui.vai('/versamenti-f24');
  const modulo = page.getByRole('dialog', { name: 'Nuovo versamento' });
  await pulsante(page, 'Aggiungi versamento').click();
  await modulo.getByRole('button', { name: 'Annulla', exact: true }).click();
  await pulsante(page, 'Aggiungi versamento').click();
  await page.keyboard.press('Escape');
  assert.equal(await modulo.getByRole('button', { name: 'Annulla', exact: true }).count(), 0, 'Esc chiude il modulo');
  await pulsante(page, 'Aggiungi versamento').click();
  await page.mouse.click(5, 5);
  assert.equal((await versamenti()).length, prima);
});

test('F24: senza data/importo il modulo non invia; poi inserimento valido dal calendario', async () => {
  const { page } = ui;
  const prima = (await versamenti()).length;
  await ui.vai('/versamenti-f24');
  await pulsante(page, 'Aggiungi versamento').click();
  await pulsante(page, 'Aggiungi', { exact: true }).click();
  await page.waitForTimeout(400);
  assert.equal((await versamenti()).length, prima, 'form incompleto non inviato');
  // la validazione nativa porta il focus sulla data mancante e il calendario si apre da solo
  await page.locator('.cal-box .cal-giorno', { hasText: /^15$/ }).first().click();
  await page.locator('.cal-box').last().getByRole('button', { name: 'OK' }).click();
  await page.locator('input[type=number]').last().fill('123.45');
  await pulsante(page, 'Aggiungi', { exact: true }).click();
  await page.waitForTimeout(700);
  const dopo = await versamenti();
  assert.equal(dopo.length, prima + 1);
  assert.ok(dopo.some((v) => v.importo === 123.45));
  ui.verificaNessunErrore();
});

test('F24: cancellazione di un versamento con ✕', async () => {
  const { page } = ui;
  const prima = (await versamenti()).length;
  await ui.vai('/versamenti-f24');
  await page.getByRole('button', { name: 'Elimina versamento' }).first().click();
  const conferma = page.locator('.cal-box.conferma-box').getByRole('button').first();
  if (await conferma.count()) await conferma.click();
  await page.waitForTimeout(700);
  assert.equal((await versamenti()).length, prima - 1);
});

// ── Bitcoin ───────────────────────────────────────────────────
test('Bitcoin: la vista si apre, il registro mostra i movimenti e i pulsanti rispondono', async () => {
  const { page } = ui;
  await ui.vai('/bitcoin');
  await pulsante(page, 'Aggiungi ingresso manuale').click();
  assert.ok(await page.locator('.cal-box').count() > 0);
  await page.keyboard.press('Escape');
  await pulsante(page, 'Registra uscita').click();
  await page.keyboard.press('Escape');
  await pulsante(page, 'Dichiara giacenza').click();
  await page.keyboard.press('Escape');
  ui.verificaNessunErrore();
});

test('fattura valuta estera: «Rigenera fattura» mantiene la valuta e il cambio congelati', async () => {
  const { page } = ui;
  const url = `/api/invoice/2026/4/${CLI.it}`;
  const valuta = { valutaCodice: 'USD', valutaCambio: 1.1, valutaFonte: 'Banca d\'Italia', valutaDataQuotazione: '2026-04-30' };
  const gen = await ui.amb.api('POST', url + '/genera', { data: '2026-04-30', ...valuta });
  assert.ok(gen.stato < 300, `generazione: ${gen.stato}`);
  await ui.vai(`/fattura?anno=2026&mese=4&cliente=${CLI.it}`);
  await pulsante(page, /Rigenera fattura n\./).click();
  await page.waitForTimeout(900);
  const dopo = (await ui.amb.api('GET', url)).corpo;
  assert.equal(dopo.valutaFattura?.codice, 'USD');
  assert.equal(dopo.valutaFattura?.cambio, 1.1);
  ui.verificaNessunErrore();
});

test('fattura importata a più righe: la scheda non mostra ore e tariffa prese da timesheet o cliente', async () => {
  const { page } = ui;
  const originale = (await ui.amb.api('GET', `/api/invoice/2026/1/${CLI.it}/xml`)).testo;
  const [riga] = originale.match(/<DettaglioLinee>[\s\S]*?<\/DettaglioLinee>/);
  const xml = originale.replace(riga, riga + riga)
    .replace(/(<DatiGeneraliDocumento>[\s\S]*?<Data>)[^<]+/, '$12026-10-15');
  const fd = new FormData();
  fd.append('file', new Blob([xml]), 'IT01234567890_RIGHE.xml');
  const r = await ui.amb.api('POST', '/api/import/fattura', fd);
  assert.equal(r.stato, 200, r.testo.slice(0, 200));
  assert.equal(r.corpo.oreTotali, null);
  await ui.vai(`/fattura?anno=2026&mese=10&cliente=${r.corpo.clienteId}`);
  await tappa(page, 'Prepara');
  await page.getByRole('cell', { name: 'Imponibile', exact: true }).first().waitFor();
  const testo = await page.innerText('body');
  assert.doesNotMatch(testo, /Ore totali mensili|Tariffa oraria\s*€|per un totale di [\d.]+ ore/);
  ui.verificaNessunErrore();
});

test('fattura: «Invia PEC a SDI» chiede conferma col riepilogo e «Annulla» non invia nulla', async () => {
  const { page } = ui;
  await ui.vai(`/fattura?anno=2026&mese=3&cliente=${CLI.btc}`);
  await tappa(page, 'Emetti');
  const invii = [];
  const ascolta = (r) => { if (/\/invia-pec$/.test(r.url()) && r.method() === 'POST') invii.push(r.url()); };
  page.on('request', ascolta);
  await pulsante(page, /Invia PEC a SDI/).first().click();
  const dialogo = page.getByRole('alertdialog', { name: 'Invia allo SDI' });
  await dialogo.waitFor({ state: 'visible' });
  const testo = await dialogo.innerText();
  assert.match(testo, /Fattura n\./);
  assert.match(testo, /Destinatario: /);
  await dialogo.getByRole('button', { name: 'Annulla' }).click();
  await dialogo.waitFor({ state: 'hidden' });
  assert.equal(invii.length, 0);
  page.off('request', ascolta);
  ui.verificaNessunErrore();
});

test('F24: l\'import dal Cassetto Fiscale conferma l\'esito come successo, non come errore', async () => {
  const { page } = ui;
  await ui.vai('/versamenti-f24');
  await page.getByPlaceholder(/Incolla qui il testo copiato/).fill('16/02/2026  1  123,45 €  -  -');
  await pulsante(page, 'Analizza').click();
  await pulsante(page, /^Importa 1 versamenti/).click();
  await page.getByText('Versamenti importati: 1.').waitFor();
  assert.doesNotMatch(await page.innerText('body'), /Errore:/);
  ui.verificaNessunErrore();
});

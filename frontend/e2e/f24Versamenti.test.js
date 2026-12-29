// Simulazione utente: anno di apertura della pagina F24, «Residuo» senza INPS, anno di riferimento dei contributi
// e avviso in dashboard quando le regole dell'anno non sono ancora pubblicate.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { avviaUi, pulsante, popup } from './ui.js';

let ui;
before(async () => {
  ui = await avviaUi({ extra: ['regoleFiscali'] });
  await ui.amb.api('POST', '/api/regole-fiscali/2026/conferma');
});
after(async () => { await ui.chiudi(); });

const annoInPagina = (page) => page.locator('.page-head .select-field-testo').innerText();
const riquadro = async (etichetta) => (await ui.page.locator('.stat', { hasText: etichetta }).locator('.value').innerText()).replace(/\s/g, ' ');
const elenco = (page) => page.locator('.card', { has: page.getByRole('heading', { name: /^Elenco versamenti/ }) });
const scegli = async (page, bottone, voce) => {
  await bottone.click();
  await popup(page).getByRole('option', { name: voce, exact: true }).click();
  await popup(page).getByRole('button', { name: 'OK' }).click();
};
const orologio = (anno, giorno = '01-05') => ui.page.clock.setFixedTime(new Date(`${anno}-${giorno}T10:00:00Z`));

test('anno prima vuoto: la pagina F24 si apre su quello in corso', async () => {
  await orologio(2026);
  await ui.vai('/versamenti-f24');
  await elenco(ui.page).waitFor();
  assert.equal(await annoInPagina(ui.page), '2026');
  ui.verificaNessunErrore();
});

test('gennaio 2027: F24 si apre sul 2026, le altre viste restano sul 2027; la scelta fatta in F24 dura e non le tocca', async () => {
  const { page } = ui;
  await orologio(2027);
  await ui.vai('/dashboard');
  await page.getByText('Regole fiscali 2027 disponibili e non ancora confermate.').waitFor(); // pacchetto 2027 incluso
  assert.equal(await annoInPagina(page), '2027');
  await page.getByRole('link', { name: 'Apri F24' }).click();
  await elenco(page).waitFor();
  assert.equal(await annoInPagina(page), '2026');
  await page.getByRole('heading', { name: 'Versamenti stimati F24', exact: true }).waitFor();
  await page.getByRole('button', { name: 'Scarica F24 (precompilato)' }).first().waitFor(); // scadenze di giugno e novembre 2027

  await scegli(page, page.locator('.page-head .select-field'), '2025');
  await page.getByRole('heading', { name: 'Elenco versamenti 2025' }).waitFor();
  await page.goBack();
  await page.getByText('Regole fiscali 2027 disponibili e non ancora confermate.').waitFor();
  assert.equal(await annoInPagina(page), '2027');
  await page.getByRole('link', { name: 'Apri F24' }).click();
  await elenco(page).waitFor();
  assert.equal(await annoInPagina(page), '2025');
  ui.verificaNessunErrore();
});

test('dopo il II acconto del 30 novembre F24 si apre sull\'anno in corso, quel giorno ancora sull\'anno prima', async () => {
  for (const [giorno, atteso] of [['11-30', '2026'], ['12-15', '2027']]) {
    await orologio(2027, giorno);
    await ui.vai('/versamenti-f24');
    await elenco(ui.page).waitFor();
    assert.equal(await annoInPagina(ui.page), atteso, giorno);
  }
  ui.verificaNessunErrore();
});

test('«Versato» e «Residuo» non contano l\'INPS', async () => {
  await orologio(2027);
  await ui.vai('/versamenti-f24');
  await elenco(ui.page).waitFor();
  // Modello: 500 € di imposta e 300 € di INPS versati nel 2026.
  assert.equal(await riquadro('Versato (senza INPS)'), '500,00 €');
  const { impostaStimata } = (await ui.amb.api('GET', '/api/forfettario/dashboard?anno=2026')).corpo;
  const residuo = Number((await riquadro('Residuo da versare')).replace(/[^\d,]/g, '').replace(',', '.'));
  assert.equal(residuo, Number((impostaStimata - 500).toFixed(2)));
  ui.verificaNessunErrore();
});

test('anno di riferimento: attivo solo per INPS, salvato e usato nella stima; versamento di un altro anno segnalato', async () => {
  const { page } = ui;
  await orologio(2027);
  await ui.vai('/versamenti-f24');
  await elenco(page).waitFor();
  const modulo = page.getByRole('dialog', { name: 'Nuovo versamento' });
  const annoRif = modulo.getByRole('button', { name: 'Anno di riferimento (opzionale)' });
  const compila = async (importo) => {
    await pulsante(page, 'Aggiungi versamento').click();
    assert.equal(await annoRif.getAttribute('aria-disabled'), 'true');
    await modulo.getByText('Serve solo per i versamenti di tipo INPS.').waitFor();
    await scegli(page, modulo.locator('.field', { hasText: 'Tipo' }).locator('.select-field').first(), 'INPS');
    await scegli(page, annoRif, '2026');
    await modulo.locator('input[type=number]').fill(importo);
    await modulo.locator('.date-field').click();
  };
  // Il calendario si apre su gennaio 2027: il pagamento finisce nell'elenco del 2027.
  await compila('100');
  await popup(page).locator('.cal-giorno', { hasText: /^4$/ }).first().click();
  await popup(page).getByRole('button', { name: 'OK' }).click();
  await modulo.getByRole('button', { name: 'Aggiungi', exact: true }).click();
  await page.getByText('Versamento del 04/01/2027 registrato: è nell\'elenco dell\'anno 2027.').waitFor();
  let salvati = (await ui.amb.api('GET', '/api/forfettario/versamenti')).corpo.filter((v) => v.importo === 100);
  assert.deepEqual(salvati.map((v) => [v.tipo, v.annoRiferimento]), [['INPS', 2026]]);
  await page.getByText(/Acconti INPS 2026 stimati dall'anno precedente/).first().waitFor(); // pagato nel 2027: è un saldo

  // Un acconto pagato nel 2026: compare in elenco con il suo anno ed entra nella stima.
  await ui.amb.api('POST', '/api/forfettario/versamenti', { data: '2026-11-30', tipo: 'INPS', importo: 400, codice: 'PXX', annoRiferimento: 2026 });
  await ui.vai('/versamenti-f24');
  await page.getByText(/Acconti INPS 2026 registrati: 400,00 €/).first().waitFor();
  await elenco(page).locator('tr', { hasText: '30/11/2026' }).getByRole('cell', { name: '2026', exact: true }).waitFor();
  ui.verificaNessunErrore();
});

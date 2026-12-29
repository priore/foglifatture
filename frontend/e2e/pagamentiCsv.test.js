// Simulazione utente: pagamenti da CSV bancario (proposte, abbinamento, conferma). La mappatura delle
// colonne è già in archivio, come per un formato visto in precedenza: nessuna chiamata AI.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { avviaUi, pulsante, popup } from './ui.js';
import { writeJson } from '../../backend/src/lib/jsonStore.js';
import { firmaIntestazioni } from '../../backend/src/services/pagamentiFattureService.js';
import { CLI, ANNO } from '../../backend/src/flussi/datiModello.js';

let ui;
let manuale; // fattura aperta con residuo unico: l'unica che si può preselezionare
before(async () => {
  ui = await avviaUi();
  await writeJson('pagamentiMappingColonne.json', {
    [firmaIntestazioni(['Data', 'Importo', 'Causale'])]: { colonnaData: 0, colonnaImporto: 1, colonnaDescrizione: 2 },
  });
  const aperte = (await ui.amb.api('GET', '/api/forfettario/fatture-aperte')).corpo;
  manuale = aperte.find((f) => f.mese === 4 && f.clienteId === CLI.it);
  assert.equal(aperte.filter((f) => f.residuo === manuale.residuo).length, 1, 'il modello ha un solo residuo uguale');
});
after(async () => { await ui.chiudi(); });

const fattura = async (mese, cli) => (await ui.amb.api('GET', `/api/invoice/${ANNO}/${mese}/${cli}`)).corpo;
const righe = () => ui.page.locator('.data-table tbody tr').filter({ has: ui.page.locator('.cella-descrizione') });

async function carica(contenuto) {
  await ui.vai('/importa-storico?passo=2');
  await ui.page.locator('input[type="file"][accept=".csv"]').setInputFiles({ name: 'banca.csv', mimeType: 'text/csv', buffer: Buffer.from(contenuto) });
  await righe().first().waitFor();
}

const csv = () => `Data;Importo;Causale
${ANNO}-05-10;${manuale.residuo};bonifico saldo consulenza
${ANNO}-05-11;0,37;acconto di prova
${ANNO}-05-12;999999;giroconto di prova
`;

test('proposte: una preselezionata, una da scegliere, una senza fattura; nulla è registrato', async () => {
  await carica(csv());
  assert.equal(await righe().count(), 3);
  const [unica, daScegliere, nessuna] = [righe().nth(0), righe().nth(1), righe().nth(2)];
  assert.match(await unica.locator('.select-field').innerText(), new RegExp(`N\\. ${manuale.numero} `));
  assert.equal(await unica.getByRole('button', { name: 'Conferma' }).isDisabled(), false);
  assert.match(await daScegliere.locator('.select-field').innerText(), /seleziona fattura/);
  assert.equal(await daScegliere.getByRole('button', { name: 'Conferma' }).isDisabled(), true);
  assert.match(await nessuna.innerText(), /Nessuna fattura corrispondente/);
  assert.equal(await nessuna.getByRole('button', { name: 'Conferma' }).count(), 0);
  assert.equal((await fattura(4, CLI.it)).pagamenti?.length ?? 0, 0);
  ui.verificaNessunErrore();
});

test('scelta annullata (Annulla ed Esc): la riga resta senza fattura', async () => {
  const { page } = ui;
  await carica(csv());
  const campo = righe().nth(1).locator('.select-field');
  for (const chiudi of [() => popup(page).getByRole('button', { name: 'Annulla' }).click(), () => page.keyboard.press('Escape')]) {
    await campo.click();
    await popup(page).getByRole('option').nth(1).click();
    await chiudi();
    assert.match(await campo.innerText(), /seleziona fattura/);
    assert.equal(await righe().nth(1).getByRole('button', { name: 'Conferma' }).isDisabled(), true);
  }
  ui.verificaNessunErrore();
});

test('scelta manuale e conferma: l\'incasso va sulla fattura scelta, una volta sola anche con doppio clic', async () => {
  const { page } = ui;
  await carica(csv());
  const prima = (await fattura(3, CLI.it)).pagamenti?.length ?? 0;
  const aperte = (await ui.amb.api('GET', '/api/forfettario/fatture-aperte')).corpo;
  const scelta = aperte.find((f) => f.mese === 3 && f.clienteId === CLI.it);
  const riga = righe().nth(1);
  await riga.locator('.select-field').click();
  await popup(page).getByRole('option', { name: new RegExp(`^N\\. ${scelta.numero} \\(`) }).click();
  await popup(page).getByRole('button', { name: 'OK' }).click();
  let richieste = 0;
  const conta = (r) => { if (r.url().endsWith('/pagamenti/conferma')) richieste++; };
  page.on('request', conta);
  await riga.getByRole('button', { name: 'Conferma' }).dblclick();
  await riga.getByText('✓ Registrato').waitFor();
  await page.waitForTimeout(500);
  page.off('request', conta);
  assert.equal(richieste, 1, 'il doppio clic non invia due incassi');
  const dopo = await fattura(3, CLI.it);
  assert.equal(dopo.pagamenti.length, prima + 1);
  assert.deepEqual(dopo.pagamenti.at(-1), { data: `${ANNO}-05-11`, importo: 0.37, metodo: 'MP05' });
  ui.verificaNessunErrore();
});

test('conferma della preselezionata: fattura saldata, riga registrata', async () => {
  await carica(csv());
  const riga = righe().nth(0);
  await riga.getByRole('button', { name: 'Conferma' }).click();
  await riga.getByText('✓ Registrato').waitFor();
  assert.deepEqual((await fattura(4, CLI.it)).pagamenti, [{ data: `${ANNO}-05-10`, importo: manuale.residuo, metodo: 'MP05' }]);
  const aperte = (await ui.amb.api('GET', '/api/forfettario/fatture-aperte')).corpo;
  assert.ok(!aperte.some((f) => f.mese === 4 && f.clienteId === CLI.it));
  ui.verificaNessunErrore();
});

test('file senza movimenti riconosciuti: errore mostrato, nessuna tabella', async () => {
  const { page } = ui;
  await ui.vai('/importa-storico?passo=2');
  await page.locator('input[type="file"][accept=".csv"]').setInputFiles({ name: 'vuoto.csv', mimeType: 'text/csv', buffer: Buffer.from('Data;Importo;Causale\n') });
  await page.getByText(/Errore:/).waitFor();
  assert.equal(await righe().count(), 0);
});

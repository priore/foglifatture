// Simulazione utente: anteprima dello ZIP, con gli avvisi che seguono il cliente scelto.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { avviaUi, popup } from './ui.js';
import { creaZip } from '../../backend/src/lib/zipDiProva.js';
import { CLI, ANNO } from '../../backend/src/flussi/datiModello.js';

let ui;
before(async () => { ui = await avviaUi(); });
after(async () => { await ui.chiudi(); });

test('ZIP: nessun avviso sul reimport, avviso scegliendo un altro cliente, la selezione resta', async () => {
  const { page } = ui;
  const xml = (await ui.amb.api('GET', `/api/invoice/${ANNO}/2/${CLI.it}/xml`)).testo;
  await ui.vai('/importa-storico?passo=1');
  const zip = creaZip([{ nome: 'f.xml', contenuto: Buffer.from(xml) }]);
  await page.locator('input[type="file"][accept=".zip"]').setInputFiles({ name: 'a.zip', mimeType: 'application/zip', buffer: zip });
  const riga = page.locator('.data-table tbody tr').filter({ hasText: 'f.xml' });
  await riga.waitFor();
  const avviso = riga.locator('.avviso-duplicato');
  assert.equal(await avviso.count(), 0);
  await riga.getByRole('checkbox').uncheck();

  await page.locator('.select-field').filter({ hasText: 'Riconosci automaticamente' }).click();
  await popup(page).getByRole('option').nth(2).click();
  await popup(page).getByRole('button', { name: 'OK' }).click();
  await avviso.waitFor();
  assert.equal(await riga.getByRole('checkbox').isChecked(), false);
  ui.verificaNessunErrore();
});

test('ZIP: durante l\'import cliente, file e pulsante restano bloccati', async () => {
  const { page } = ui;
  let sblocca;
  const attesa = new Promise((r) => { sblocca = r; });
  await page.route('**/api/import/zip', async (route) => { await attesa; await route.continue(); });
  await page.locator('.data-table tbody tr').filter({ hasText: 'f.xml' }).getByRole('checkbox').check();
  const importa = page.getByRole('button', { name: /^Importa 1 file/ });
  await importa.click();
  const cliente = page.locator('.select-field.disabilitato');
  await cliente.waitFor();
  assert.equal(await page.getByRole('button', { name: 'Importo…' }).isDisabled(), true);
  assert.equal(await page.getByText('al termine dell\'import dello ZIP').isVisible(), true);
  sblocca();
  await cliente.waitFor({ state: 'detached' });
  await importa.waitFor();
  await page.unroute('**/api/import/zip');
  ui.verificaNessunErrore();
});

test('ZIP senza cartella archivio: un solo avviso col link, ricevute disattivate', async () => {
  const { page } = ui;
  const { sdi } = (await ui.amb.api('GET', '/api/config')).corpo;
  await ui.amb.api('PUT', '/api/config', { sdi: { ...sdi, percorsoArchivio: '' } });
  await ui.vai('/importa-storico?passo=1');
  await page.reload();
  const zip = creaZip([1, 2].map((n) => ({ nome: `IT01234567890_0000${n}_RC_001.xml`, contenuto: Buffer.from('<ns2:RicevutaConsegna/>') })));
  await page.locator('input[type="file"][accept=".zip"]').setInputFiles({ name: 'r.zip', mimeType: 'application/zip', buffer: zip });
  await page.locator('.avviso-archivio').waitFor();
  assert.equal(await page.locator('.avviso-archivio').count(), 1);
  assert.equal(await page.locator('.data-table tbody input[type="checkbox"]:disabled').count(), 2);
  assert.match(await page.locator('.avviso-archivio a').getAttribute('href'), /impostazioni\?passo=PEC/);
  await ui.amb.api('PUT', '/api/config', { sdi });
  ui.verificaNessunErrore();
});

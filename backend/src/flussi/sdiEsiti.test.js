// Flusso utente: esito SDI delle fatture condiviso tra dispositivi. Il primo dispositivo che ha le ricevute
// scrive l'esito nella fattura (sincronizzata); un altro, senza i file delle ricevute, lo legge da lì.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { rm } from 'node:fs/promises';
import { creaAmbiente } from './ambiente.js';
import { popolaModello, simulaEsitoSdi, CLI, ANNO } from './datiModello.js';

let amb;
before(async () => { amb = await creaAmbiente({ route: ['config', 'timesheet', 'invoice', 'forfettario', 'sdi'] }); await popolaModello(amb); });
after(async () => { await amb.chiudi(); });

const cronologia = async () => (await amb.api('GET', '/api/sdi/cronologia')).corpo.invii;
const scheda = (invii, progressivo) => invii.find((i) => i.progressivoInvio === progressivo);
const fattura = async (mese, cli) => (await amb.api('GET', `/api/invoice/${ANNO}/${mese}/${cli}`)).corpo;

test('la cronologia scrive l\'esito nella fattura e non lo riscrive alla chiamata successiva', async () => {
  const invii = await cronologia();
  assert.equal(scheda(invii, 'BBBBB').stato, 'accettata');
  assert.equal(scheda(invii, 'CCCCC').stato, 'scartata');
  const f = await fattura(1, CLI.rivalsa);
  assert.equal(f.invii[0].esitoSdi.stato, 'accettata');
  assert.equal(f.invii[0].esitoSdi.tipo, 'RC');
  const scarto = await fattura(1, CLI.ue);
  assert.equal(scarto.invii[0].esitoSdi.stato, 'scartata');
  assert.equal(scarto.invii[0].esitoSdi.errori[0].codice, '00300');
  await cronologia();
  assert.deepEqual((await fattura(1, CLI.rivalsa)).invii[0].esitoSdi, f.invii[0].esitoSdi);
});

test('un altro dispositivo senza le ricevute legge l\'esito dalla fattura, con data ed errori di scarto', async () => {
  const cfg = (await amb.api('GET', '/api/config')).corpo;
  await rm(cfg.sdi.percorsoArchivio, { recursive: true, force: true });
  const invii = await cronologia();
  const accettata = scheda(invii, 'BBBBB');
  assert.equal(accettata.stato, 'accettata');
  assert.ok(accettata.ricevute[0].data, 'data della risposta SDI dalla fattura');
  const scartata = scheda(invii, 'CCCCC');
  assert.equal(scartata.stato, 'scartata');
  assert.equal(scartata.ricevute[0].errori[0].codice, '00300');
});

test('invio senza ricevute né esito resta in attesa; un rinvio non eredita l\'esito del precedente', async () => {
  const cfg = (await amb.api('GET', '/api/config')).corpo;
  const { readJson, writeJson } = await import('../lib/jsonStore.js');
  const chiave = `invoices/${ANNO}-01-${CLI.ue}.json`;
  const f = await readJson(chiave);
  f.invii.push({ progressivoInvio: 'EEEEE', dataInvio: new Date(Date.now() + 1000).toISOString(), esito: 'inviata', errore: null });
  await writeJson(chiave, f);
  const s = scheda(await cronologia(), 'EEEEE');
  assert.equal(s.stato, 'in-attesa');
  assert.equal(s.tentativiPrecedenti[0].stato, 'scartata');
  assert.ok(cfg.sdi.percorsoArchivio);
});

test('ricevuta che arriva dopo: l\'esito viene registrato, senza toccare quelli già scritti', async () => {
  await simulaEsitoSdi(amb, ANNO, 3, CLI.it, 'FFFFF', 'RC');
  const prima = (await fattura(1, CLI.rivalsa)).invii[0].esitoSdi;
  const invii = await cronologia();
  assert.equal(scheda(invii, 'FFFFF').stato, 'accettata');
  assert.equal((await fattura(3, CLI.it)).invii.at(-1).esitoSdi.stato, 'accettata');
  assert.deepEqual((await fattura(1, CLI.rivalsa)).invii[0].esitoSdi, prima);
});

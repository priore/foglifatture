// Flusso utente «Prima configurazione guidata»: cliente (ore o solo fatture), dati del fornitore, poi «Completa i dati» alla prima fattura.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { creaAmbiente } from './ambiente.js';

let amb;
before(async () => { amb = await creaAmbiente({ route: ['config', 'timesheet', 'invoice', 'forfettario', 'sdi'] }); });
after(async () => { await amb?.chiudi(); });

const config = async () => (await amb.api('GET', '/api/config')).corpo;
const fatti = async () => (await amb.api('GET', '/api/forfettario/per-iniziare')).corpo.passi.filter((p) => p.fatto).map((p) => p.id);

test('archivio nuovo: un solo cliente vuoto, flag spento, nessun passo fatto', async () => {
  const c = await config();
  assert.equal(c.clienti.length, 1);
  assert.equal(c.clienti[0].denominazione, '');
  assert.equal(c.primaConfigurazioneChiusa, false);
  assert.deepEqual(await fatti(), []);
});

test('passo 1 «solo fatture»: si compila il cliente vuoto, nessuna seconda voce, l\'id resta stabile', async () => {
  const c = await config();
  const r = await amb.api('PUT', '/api/config', { clienti: c.clienti.map((x, i) => (i === 0 ? { ...x, denominazione: 'Studio Esempio Srl', gestione: 'fatture' } : x)) });
  assert.equal(r.stato, 200);
  const dopo = await config();
  assert.equal(dopo.clienti.length, 1);
  assert.equal(dopo.clienti[0].gestione, 'fatture');
  assert.equal(dopo.clienti[0].id, r.corpo.clienti[0].id);
  assert.equal(dopo.clienti[0].id, (await config()).clienti[0].id);
  assert.deepEqual(await fatti(), ['cliente']);
});

test('passo 2: nome, partita IVA e flag; il regime resta RF19 e gli altri campi non si perdono; ripetuto è identico', async () => {
  const corpo = { fornitore: { denominazione: 'Mario Bianchi', partitaIva: '01234567890' }, primaConfigurazioneChiusa: true };
  for (let i = 0; i < 2; i++) assert.equal((await amb.api('PUT', '/api/config', corpo)).stato, 200);
  const c = await config();
  assert.equal(c.fornitore.denominazione, 'Mario Bianchi');
  assert.equal(c.fornitore.regimeFiscale, 'RF19');
  assert.equal(c.primaConfigurazioneChiusa, true);
  assert.deepEqual(await fatti(), ['dati', 'cliente']);
});

test('un salvataggio che non nomina il flag non lo spegne', async () => {
  await amb.api('PUT', '/api/config', { fornitore: { cap: '00100' } });
  assert.equal((await config()).primaConfigurazioneChiusa, true);
});

test('il flag accetta solo un booleano vero: una stringa non lo accende', async () => {
  await amb.api('PUT', '/api/config', { primaConfigurazioneChiusa: false });
  await amb.api('PUT', '/api/config', { primaConfigurazioneChiusa: 'true' });
  assert.equal((await config()).primaConfigurazioneChiusa, false);
  await amb.api('PUT', '/api/config', { primaConfigurazioneChiusa: true });
  assert.equal((await config()).primaConfigurazioneChiusa, true);
});

test('cliente estero: l\'identificativo fiscale si salva (alfanumerico), un cliente italiano resta a undici cifre', async () => {
  const c = await config();
  const ok = await amb.api('PUT', '/api/config', { clienti: c.clienti.map((x, i) => (i === 0 ? { ...x, paese: 'DE', partitaIva: 'DE123456789' } : x)) });
  assert.equal(ok.stato, 200);
  assert.equal((await config()).clienti[0].partitaIva, 'DE123456789');
  const url = `/api/invoice/2026/1/${c.clienti[0].id}/dati-mancanti`;
  assert.equal((await amb.api('GET', url)).corpo.clienteEstero, true);
  const ko = await amb.api('PUT', '/api/config', { clienti: c.clienti.map((x, i) => (i === 0 ? { ...x, paese: 'DE', partitaIva: 'DE 12-34' } : x)) });
  assert.equal(ko.stato, 400);
  const it = await amb.api('PUT', '/api/config', { clienti: c.clienti.map((x, i) => (i === 0 ? { ...x, paese: 'IT', partitaIva: 'DE123456789' } : x)) });
  assert.equal(it.stato, 400);
  await amb.api('PUT', '/api/config', { clienti: c.clienti.map((x, i) => (i === 0 ? { ...x, paese: 'IT', partitaIva: '' } : x)) });
});

test('«Completa i dati»: elenca i campi mancanti, si svuota dopo il salvataggio, cliente sconosciuto 404', async () => {
  const c = await config();
  const id = c.clienti[0].id;
  const url = `/api/invoice/2026/1/${id}/dati-mancanti`;
  const prima = (await amb.api('GET', url)).corpo;
  assert.equal(prima.clienteDenominazione, 'Studio Esempio Srl');
  assert.equal(prima.clienteEstero, false);
  const chiavi = prima.mancanti.map((m) => `${m.sezione}.${m.campo}`);
  assert.ok(chiavi.includes('fornitore.codiceFiscale') && chiavi.includes('cliente.partitaIva') && chiavi.includes('cliente.codiceDestinatarioSdi'));
  assert.ok(!chiavi.includes('fornitore.cap'), 'il CAP salvato prima non si richiede');
  await amb.api('PUT', '/api/config', {
    fornitore: { codiceFiscale: 'BNCMRA80A01H501U', indirizzo: 'Via Esempio 1', cap: '00100', comune: 'Roma', provincia: 'RM' },
    clienti: c.clienti.map((x) => ({ ...x, partitaIva: '98765432109', indirizzo: 'Via Cliente 2', cap: '20100', comune: 'Milano', provincia: 'MI', codiceDestinatarioSdi: '0000000' })),
  });
  assert.deepEqual((await amb.api('GET', url)).corpo.mancanti, []);
  assert.equal((await amb.api('GET', '/api/invoice/2026/1/non-esiste/dati-mancanti')).stato, 404);
});

test('salvataggi ripetuti dei due passi (doppio tocco su «Continua»): un solo cliente, nessun errore', async () => {
  const c = await config();
  for (let i = 0; i < 4; i++) assert.equal((await amb.api('PUT', '/api/config', { clienti: c.clienti, primaConfigurazioneChiusa: true })).stato, 200);
  assert.equal((await config()).clienti.length, 1);
});

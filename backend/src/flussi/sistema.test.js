// Flusso utente: impostazioni di sistema (cartella dati spostata/aperta, termini d'uso, promemoria,
// segreti mai restituiti dall'API). Sandbox: puntatori e cartelle temporanee.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { mkdir, writeFile, readFile } from 'node:fs/promises';
import path from 'node:path';
import { creaAmbiente } from './ambiente.js';
import { popolaModello, CLI, ANNO } from './datiModello.js';

const FILE_ARCHIVIO = 'config' + '.json';

let amb;
before(async () => { amb = await creaAmbiente(); await popolaModello(amb); });
after(async () => { await amb.chiudi(); });

test('GET configurazione: nessuna password in chiaro verso il client', async () => {
  const r = await amb.api('GET', '/api/config');
  assert.equal(r.stato, 200);
  assert.ok(!/BEGIN (RSA|PRIVATE)|sk-[A-Za-z0-9]{20}/.test(r.testo));
  for (const [sezione, campo] of [['pec', 'passwordMittente'], ['backup', 'password']]) {
    const v = r.corpo[sezione][campo];
    assert.ok(!v || /^[•*]+$/.test(v) || /placeholder/i.test(v), `${sezione}.${campo} esposto`);
  }
});

test('PUT configurazione con corpo null o non JSON: 400, non 500', async () => {
  for (const corpo of [null, 'testo']) {
    const r = await amb.api('PUT', '/api/config', corpo);
    assert.equal(r.stato, 400, JSON.stringify(corpo));
  }
});

test("termini d'uso: senza approvazione specifica non si accettano, poi accettati e ricordati", async () => {
  const t = (await amb.api('GET', '/api/termini')).corpo;
  assert.equal(t.accettati, false);
  assert.equal((await amb.api('POST', '/api/termini/accetta', {})).stato, 400);
  assert.equal((await amb.api('POST', '/api/termini/accetta', { approvazioneSpecifica: 'si' })).stato, 400);
  assert.equal((await amb.api('POST', '/api/termini/accetta', { approvazioneSpecifica: true })).stato, 200);
  assert.equal((await amb.api('GET', '/api/termini')).corpo.accettati, true);
});

test('promemoria fine mese: attivazione e disattivazione persistono', async () => {
  assert.equal((await amb.api('PUT', '/api/reminder/impostazioni', { abilitato: true })).corpo.abilitato, true);
  assert.equal((await amb.api('GET', '/api/config')).corpo.reminder.abilitato, true);
  assert.equal((await amb.api('PUT', '/api/reminder/impostazioni', { abilitato: false })).corpo.abilitato, false);
});

test("cartella dati: percorso mancante o uguale all'attuale rifiutati; cartella non vuota rifiutata", async () => {
  assert.equal((await amb.api('PUT', '/api/config/percorso-dati', {})).stato, 400);
  assert.equal((await amb.api('PUT', '/api/config/percorso-dati', { percorso: amb.dati })).stato, 400);
  const piena = path.join(amb.radice, 'piena');
  await mkdir(piena, { recursive: true });
  await writeFile(path.join(piena, 'altro.txt'), 'x');
  const r = await amb.api('PUT', '/api/config/percorso-dati', { percorso: piena });
  assert.equal(r.stato, 400);
  assert.match(r.corpo.errore, /non è vuota/);
  assert.equal((await amb.api('GET', `/api/invoice/${ANNO}/1/${CLI.it}`)).stato, 200, 'dati attuali intatti');
});

test('cartella dati: spostamento in cartella vuota conserva fatture, timesheet e puntatore', async () => {
  const prima = (await amb.api('GET', `/api/invoice/${ANNO}/1/${CLI.it}`)).corpo;
  const nuova = path.join(amb.radice, 'nuova-cartella');
  const r = await amb.api('PUT', '/api/config/percorso-dati', { percorso: nuova });
  assert.equal(r.stato, 200, r.testo.slice(0, 200));
  assert.deepEqual((await amb.api('GET', `/api/invoice/${ANNO}/1/${CLI.it}`)).corpo, prima);
  assert.ok((await amb.api('GET', '/api/timesheet')).corpo.length >= 15);
  const puntatore = JSON.parse(await readFile(process.env.FOGLIFATTURE_PUNTATORE_DATI, 'utf-8'));
  assert.equal(puntatore.percorso, nuova);
  const nuovoPag = await amb.api('POST', '/api/forfettario/pagamenti/conferma', { anno: ANNO, mese: 3, clienteId: CLI.it, dataPagamento: `${ANNO}-06-01`, importo: 10 });
  assert.equal(nuovoPag.stato, 200);
});

test('apri archivio esistente: cartella senza archivio rifiutata, con archivio valido aperta senza copiare', async () => {
  const vuota = path.join(amb.radice, 'vuota');
  await mkdir(vuota, { recursive: true });
  assert.equal((await amb.api('PUT', '/api/config/percorso-dati/apri', { percorso: vuota })).stato, 400);
  assert.equal((await amb.api('PUT', '/api/config/percorso-dati/apri', {})).stato, 400);
  const altro = path.join(amb.radice, 'altro-archivio');
  await mkdir(altro, { recursive: true });
  await writeFile(path.join(altro, FILE_ARCHIVIO), JSON.stringify({
    fornitore: { denominazione: 'Altro Studio', partitaIva: '01234567890', codiceFiscale: 'RSSMRA80A01H501Z' }, clienti: [],
  }));
  const ok = await amb.api('PUT', '/api/config/percorso-dati/apri', { percorso: altro });
  assert.equal(ok.stato, 200);
  assert.equal((await amb.api('GET', '/api/config')).corpo.fornitore.denominazione, 'Altro Studio');
});

test('riavvio: un altro sito non può chiederlo, la pagina dell\'app e gli strumenti locali sì', async (t) => {
  const sis = await creaAmbiente({ route: ['sistema'] });
  const uscite = t.mock.method(process, 'exit', () => {});
  const chiama = async (intestazioni) => (await fetch(`${sis.base}/api/sistema/riavvia`, { method: 'POST', headers: intestazioni })).status;
  const attesa = () => new Promise((ok) => setTimeout(ok, 350));
  try {
    for (const rifiutata of [
      { 'Sec-Fetch-Site': 'cross-site' },
      { 'Sec-Fetch-Site': 'same-site' },
      { Origin: 'https://example.com' },
      { Origin: 'null' },
      { Origin: 'non-un-indirizzo' },
      { Origin: 'http://127.0.0.1:1' },
    ]) assert.equal(await chiama(rifiutata), 403, JSON.stringify(rifiutata));
    await attesa();
    assert.equal(uscite.mock.callCount(), 0, 'nessun riavvio dalle richieste rifiutate');
    const ammesse = [{}, { Origin: sis.base }, { 'Sec-Fetch-Site': 'same-origin', Origin: 'http://localhost:5173' }];
    for (const ammessa of ammesse) assert.equal(await chiama(ammessa), 200, JSON.stringify(ammessa));
    await attesa();
    assert.equal(uscite.mock.callCount(), ammesse.length);
  } finally { await sis.chiudi(); }
});

test('ogni /api rifiuta le scritture da un altro sito, senza toccare i dati', async () => {
  const sito = await creaAmbiente({ route: ['config', 'timesheet', 'invoice', 'reminder', 'cloud'] });
  try {
    await popolaModello(sito);
    const config = () => readFile(path.join(sito.dati, FILE_ARCHIVIO), 'utf-8');
    const prima = await config();
    const ore = async () => (await sito.api('GET', `/api/timesheet/${ANNO}/1/${CLI.it}`)).testo;
    const orePrima = await ore();
    const chiama = async (metodo, percorso, intestazioni) => (await fetch(sito.base + percorso, {
      method: metodo, headers: { 'Content-Type': 'application/json', ...intestazioni }, body: JSON.stringify({ abilitato: true }),
    })).status;
    for (const intestazioni of [{ 'Sec-Fetch-Site': 'cross-site' }, { Origin: 'https://example.com' }]) {
      for (const [metodo, percorso] of [
        ['PUT', '/api/config'], ['PUT', '/api/reminder/impostazioni'], ['PUT', `/api/timesheet/${ANNO}/1/${CLI.it}`],
        ['DELETE', `/api/invoice/${ANNO}/1/${CLI.it}`], ['DELETE', '/api/cloud'], ['POST', '/API/reminder/impostazioni'],
      ]) assert.equal(await chiama(metodo, percorso, intestazioni), 403, `${metodo} ${percorso}`);
    }
    assert.equal(await config(), prima);
    assert.equal(await ore(), orePrima);
    assert.equal((await sito.api('GET', `/api/invoice/${ANNO}/1/${CLI.it}`)).stato, 200);
    assert.equal(await chiama('PUT', '/api/reminder/impostazioni', { Origin: sito.base }), 200);
    assert.notEqual(await config(), prima);
  } finally {
    await sito.api('PUT', '/api/reminder/impostazioni', { abilitato: false }); // ferma il timer, o il processo non esce
    await sito.chiudi();
  }
});

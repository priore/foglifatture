// Flusso utente dell'archivio cloud sulle route reali: provider e Keychain finti, nessuna rete esterna.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { readFile, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { creaAmbiente } from './ambiente.js';
import { popolaModello } from './datiModello.js';
import { creaFinto } from '../lib/cloudProviders.fake.js';
import { cloudCallback } from '../routes/cloudRoutes.js';
import { dipendenze, riprendiCloud, _azzera, _dimenticaAccesso } from '../services/cloudSyncService.js';

let ambiente;
const finto = creaFinto('dropbox');
const segreti = new Map();
let rifiuta401 = 0; // quante chiamate ai dati rispondono 401

before(async () => {
  ambiente = await creaAmbiente({ route: ['config', 'timesheet', 'invoice', 'forfettario', 'backup', 'import', 'reminder', 'termini', 'cloud'] });
  await popolaModello(ambiente); // dati fittizi completi: l'archivio da caricare ha fornitore, clienti e documenti
  dipendenze.http = async (url, init) => {
    if (rifiuta401 && !url.endsWith('/token')) { rifiuta401 -= 1; return new Response('', { status: 401 }); }
    return finto.http(url, init);
  };
  dipendenze.segreti = {
    getPassword: async (s, a) => segreti.get(a) ?? null,
    setPassword: async (s, a, v) => { segreti.set(a, v); },
    deletePassword: async (s, a) => segreti.delete(a),
  };
  dipendenze.clienti = () => ({ clientId: 'id-prova' });
});
after(async () => { await _azzera(); await ambiente.chiudi(); });

const api = async (metodo, percorso, corpo) => (await ambiente.api(metodo, `/api/cloud${percorso}`, corpo));
const stato = async () => (await api('GET', '/stato')).corpo;
const sincronizza = async () => (await api('POST', '/sincronizza')).corpo;
const collega = async () => {
  await api('POST', '/login', { provider: 'dropbox' });
  return (await api('POST', '/codice', { codice: ' codice ' })).corpo;
};
// Chiusura e riapertura dell'app con la disconnessione salvata su disco.
const riavviaDisconnesso = async () => {
  await sincronizza();
  await _azzera();
  const file = path.join(process.env.FOGLIFATTURE_CLOUD_DIR, 'stato.json');
  await writeFile(file, JSON.stringify({ ...JSON.parse(await readFile(file, 'utf-8')), connesso: false }));
  await riprendiCloud();
  return sincronizza();
};

test('normale: codice senza login rifiutato, poi login, caricamento archivio e sincronizzazione', async () => {
  assert.equal((await api('POST', '/codice', { codice: 'x' })).stato, 400);
  assert.equal((await collega()).remoto, 'vuoto');
  assert.equal((await api('POST', '/archivio', { azione: 'carica' })).corpo.archivio, true);
  assert.match(finto.file.get('config.json').dati.toString(), /Studio Prova di Mario Rossi/);
  const s = await sincronizza();
  assert.equal(s.connesso, true);
  assert.equal(s.errore, null);
});

test('limite: un 401 isolato non scollega', async () => {
  rifiuta401 = 1;
  const s = await sincronizza();
  assert.equal(rifiuta401, 0);
  assert.equal(s.connesso, true);
  assert.equal(s.errore, null);
});

test('limite: client id mancante all\'avvio non scollega, al giro dopo si riprende', async () => {
  dipendenze.clienti = () => ({ clientId: '' });
  _dimenticaAccesso();
  assert.equal((await sincronizza()).connesso, true);
  dipendenze.clienti = () => ({ clientId: 'id-prova' });
  assert.equal((await sincronizza()).errore, null);
});

test('inatteso: riavvio da disconnesso con token ancora valido torna collegato senza login', async () => {
  assert.equal((await riavviaDisconnesso()).connesso, true);
});

test('inatteso: token revocato resta scollegato anche riprovando; ricollegando due volte si riprende', async () => {
  segreti.set('cloud.dropbox.refreshToken', 'revocato');
  assert.equal((await riavviaDisconnesso()).connesso, false);
  assert.equal((await sincronizza()).connesso, false);
  await api('POST', '/login', { provider: 'dropbox' }); // login abbandonato
  assert.equal((await stato()).connesso, false);
  await collega();
  const s = await collega();
  assert.equal(s.connesso, true);
  assert.equal(s.archivio, true);
});

test('inatteso: ricollegare con un altro account è rifiutato, con lo stesso account si riprende', async () => {
  finto.account = 'account-altrui';
  await api('POST', '/login', { provider: 'dropbox' });
  const r = await api('POST', '/codice', { codice: 'codice' });
  assert.equal(r.stato, 400);
  assert.match(r.corpo.errore, /account diverso/);
  finto.account = 'account-1';
  assert.equal((await collega()).connesso, true);
});

test('limite: il provider rifiuta sempre il rinnovo (non è una revoca): dopo tre giri si chiede di ricollegare', async () => {
  const originale = dipendenze.http;
  dipendenze.http = async (url, init) => (url.endsWith('/token') ? new Response('{"error":"invalid_client"}', { status: 400 }) : originale(url, init));
  _dimenticaAccesso();
  const esiti = [];
  for (let i = 0; i < 3; i += 1) esiti.push((await sincronizza()).connesso);
  assert.deepEqual(esiti, [true, true, false]);
  dipendenze.http = originale;
  assert.equal((await collega()).connesso, true);
});

test('inatteso: consenso negato nel browser, l\'app riceve il motivo e si può ricominciare', async () => {
  const { state } = (await api('POST', '/login', { provider: 'dropbox' })).corpo;
  const res = { status() { return this; }, type() { return this; }, send() { return this; } };
  await cloudCallback({ query: { error: 'access_denied', state } }, res);
  assert.match((await stato()).erroreLogin, /non è stata concessa/);
  assert.equal((await api('POST', '/codice', { codice: 'codice' })).stato, 400);
  assert.equal((await collega()).erroreLogin, null);
});

test('normale e ripetuto: scollega due volte, nessun segreto rimasto', async () => {
  assert.equal((await api('DELETE', '')).corpo.collegato, false);
  assert.equal((await api('DELETE', '')).corpo.collegato, false);
  assert.equal(segreti.size, 0);
});

for (const azione of ['carica', 'apri']) {
  test(`limite: installazione mai configurata (senza fornitore), «${azione}» collega l'archivio`, async () => {
    await _azzera();
    process.env.FOGLIFATTURE_CLOUD_DIR = path.join(ambiente.radice, `cloud-${azione}`);
    finto.file.clear();
    if (azione === 'apri') finto.scrivi('config.json', Buffer.from('{}')); // archivio caricato da un dispositivo nuovo
    await ambiente.conDatiVuoti(async () => {
      await collega();
      const r = await api('POST', '/archivio', { azione });
      assert.equal(r.stato, 200, r.testo);
      assert.equal(r.corpo.archivio, true);
      assert.equal((await ambiente.api('GET', '/api/config')).stato, 200);
      assert.equal((await sincronizza()).errore, null);
      await api('DELETE', '');
    });
  });
}

test('inatteso: «apri» di un archivio illeggibile non resta salvato a metà', async () => {
  await _azzera();
  process.env.FOGLIFATTURE_CLOUD_DIR = path.join(ambiente.radice, 'cloud-rotto');
  finto.file.clear();
  finto.scrivi('config.json', Buffer.from('{non json'));
  await ambiente.conDatiVuoti(async () => {
    await collega();
    assert.equal((await api('POST', '/archivio', { azione: 'apri' })).stato, 400);
    assert.equal((await stato()).archivio, false);
    await api('DELETE', '');
  });
});

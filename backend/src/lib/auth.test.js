// Autenticazione con il server vero (src/server.js): route protette, login Google simulato (email ammessa o no),
// login non configurato, richieste da altri siti. Cartella dati temporanea, porta casuale, nessun lavoro in background.
import '../testSetup.js';
import { test, before, after, mock } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, mkdir, rm, writeFile, readFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import express from 'express';
import keytar from 'keytar';
import { OAuth2 } from 'oauth';
import { Strategy as GoogleStrategy } from 'passport-google-oauth20';
import { guardiaRete } from '../flussi/guardie.js';

const muto = { debug() {}, info() {}, warn() {}, error() {} };
mock.module(new URL('./logger.js', import.meta.url), { namedExports: { logger: muto, pecLogger: muto, sdiLogger: muto } });

const CLIENT_ID = 'id-finto.apps.googleusercontent.com';
let radice, server, base, guardia, emailDalProfilo, rotte;

before(async () => {
  radice = await mkdtemp(path.join(os.tmpdir(), 'auth-'));
  await mkdir(path.join(radice, 'dati'));
  await writeFile(path.join(radice, 'puntatore.json'), JSON.stringify({ percorso: path.join(radice, 'dati') }));
  const ambiente = path.join(radice, 'ambiente-vuoto');
  await writeFile(ambiente, '');
  Object.assign(process.env, {
    DOTENV_PATH: ambiente, // il server non deve caricare il file di ambiente vero
    FOGLIFATTURE_PUNTATORE_DATI: path.join(radice, 'puntatore.json'),
    FOGLIFATTURE_CLOUD_DIR: path.join(radice, 'cloud'),
    FOGLIFATTURE_ENV_PATH: ambiente,
    FOGLIFATTURE_ID_DISPOSITIVO: path.join(radice, 'dispositivo.json'),
    GOOGLE_CLIENT_ID: CLIENT_ID,
    ALLOWED_EMAIL: 'uno@example.com, due@example.com',
    SESSION_SECRET: 'segreto-finto',
  });
  await keytar.setPassword('Timesheet-Fatturazione', 'oauth.googleClientSecret', 'client-secret-finto');
  guardia = guardiaRete();
  // Google simulato: lo scambio del codice e il profilo non escono dalla macchina.
  mock.method(OAuth2.prototype, 'getOAuthAccessToken', (code, params, cb) => cb(null, 'token-finto', null, {}));
  mock.method(GoogleStrategy.prototype, 'userProfile', (token, done) => done(null, { displayName: 'Utente Prova', emails: emailDalProfilo ? [{ value: emailDalProfilo }] : [] }));
  // Il listen di server.js: porta casuale solo su localhost, senza la callback che avvia i lavori periodici.
  const listen = express.application.listen;
  let pronto;
  const avviato = new Promise((ok) => { pronto = ok; });
  express.application.listen = function () { server = listen.call(this, 0, '127.0.0.1', pronto); return server; };
  await import('../server.js');
  await avviato;
  express.application.listen = listen;
  base = `http://127.0.0.1:${server.address().port}`;
  const sorgente = await readFile(path.join(import.meta.dirname, '..', 'server.js'), 'utf-8');
  rotte = [...sorgente.matchAll(/app\.use\('(\/api\/[^']+)'/g)].map((m) => m[1]);
});

after(async () => {
  server.closeAllConnections();
  await new Promise((ok) => server.close(ok));
  guardia.ripristina();
  await rm(radice, { recursive: true, force: true });
});

const chiama = (percorso, { cookie, headers = {}, ...init } = {}) =>
  fetch(base + percorso, { redirect: 'manual', ...init, headers: { ...headers, ...(cookie ? { cookie } : {}) } });

async function accedi(email) {
  emailDalProfilo = email;
  const r = await chiama('/auth/google/callback?code=codice-finto');
  return { destinazione: r.headers.get('location'), cookie: r.headers.get('set-cookie')?.split(';')[0], setCookie: r.headers.get('set-cookie') };
}

const stato = async (cookie) => (await chiama('/auth/stato', { cookie })).json();

test('senza sessione: ogni route /api montata dal server risponde 401', async () => {
  assert.ok(rotte.length >= 20, `route lette da server.js: ${rotte.length}`);
  for (const rotta of rotte) {
    const r = await chiama(rotta);
    assert.equal(r.status, 401, rotta);
    assert.deepEqual(await r.json(), { errore: 'Non autenticato' }, rotta);
  }
  assert.equal((await chiama('/api/config', { method: 'PUT', headers: { 'content-type': 'application/json' }, body: '{}' })).status, 401);
  assert.deepEqual(await stato(), { autenticazioneAttiva: true, autenticato: false, utente: null });
});

test('cookie inventato: 401', async () => {
  assert.equal((await chiama('/api/config', { cookie: 'connect.sid=s%3Afalso.firma' })).status, 401);
});

test('avvio del login: rimanda a Google con il client id configurato', async () => {
  const r = await chiama('/auth/google');
  assert.equal(r.status, 302);
  const url = new URL(r.headers.get('location'));
  assert.equal(url.hostname, 'accounts.google.com');
  assert.equal(url.searchParams.get('client_id'), CLIENT_ID);
  assert.equal(url.searchParams.get('redirect_uri'), `${base}/auth/google/callback`);
  assert.equal(url.searchParams.get('scope'), 'profile email');
});

test('email ammessa (anche la seconda dell\'elenco): sessione valida fino al logout', async () => {
  for (const email of ['uno@example.com', 'due@example.com']) {
    const { destinazione, cookie, setCookie } = await accedi(email);
    assert.equal(destinazione, '/');
    assert.match(setCookie, /HttpOnly/);
    assert.match(setCookie, /SameSite=Lax/);
    assert.equal((await chiama('/api/config', { cookie })).status, 200);
    assert.deepEqual(await stato(cookie), { autenticazioneAttiva: true, autenticato: true, utente: { email, nome: 'Utente Prova' } });
    assert.equal((await chiama('/auth/logout', { method: 'POST', cookie })).status, 200);
    assert.equal((await chiama('/api/config', { cookie })).status, 401);
  }
});

test('email non ammessa, assente o solo simile: nessuna sessione', async () => {
  for (const email of ['altro@example.com', null, 'uno@example.com.example.net', 'no@example.com']) {
    const { destinazione, cookie } = await accedi(email);
    assert.equal(destinazione, '/?errore=email-non-autorizzata', String(email));
    assert.equal(cookie, undefined);
  }
});

test('elenco email vuoto: con il login configurato non entra nessuno', async (t) => {
  const elenco = process.env.ALLOWED_EMAIL;
  t.after(() => { process.env.ALLOWED_EMAIL = elenco; });
  process.env.ALLOWED_EMAIL = '';
  assert.equal((await accedi('uno@example.com')).cookie, undefined);
});

test('richieste di modifica da un altro sito: 403 anche con la sessione; la lettura resta possibile', async () => {
  const { cookie } = await accedi('uno@example.com');
  const post = (headers) => chiama('/api/nessuna', { method: 'POST', cookie, headers });
  for (const headers of [{ 'sec-fetch-site': 'cross-site' }, { 'sec-fetch-site': 'same-site' }, { origin: 'https://altro.example.com' }, { origin: 'null' }]) {
    assert.equal((await post(headers)).status, 403, JSON.stringify(headers));
  }
  for (const headers of [{ 'sec-fetch-site': 'same-origin' }, { 'sec-fetch-site': 'none' }, { origin: base }, {}]) {
    assert.notEqual((await post(headers)).status, 403, JSON.stringify(headers));
  }
  assert.equal((await chiama('/api/config', { cookie, headers: { 'sec-fetch-site': 'cross-site' } })).status, 200);
});

test('/mcp non usa la sessione: senza token valido non risponde, nemmeno a chi ha fatto il login', async () => {
  const { cookie } = await accedi('uno@example.com');
  const post = (percorso) => chiama(percorso, { method: 'POST', cookie, headers: { 'content-type': 'application/json' }, body: '{"jsonrpc":"2.0","id":1,"method":"tools/list"}' });
  assert.equal((await post('/mcp')).status, 503);
  const { impostaMcpAbilitato } = await import('../services/mcpService.js');
  await impostaMcpAbilitato(true);
  assert.equal((await post('/mcp')).status, 401);
  assert.equal((await post('/mcp?token=token-finto')).status, 401);
  assert.equal((await post('/mcp/messages?sessionId=x')).status, 401);
});

// Ultimo: spegne la configurazione.
test('login non configurato (manca il client id o il secret): tutto aperto, /auth/google torna alla pagina', async () => {
  const verifica = async () => {
    assert.equal((await chiama('/api/config')).status, 200);
    assert.deepEqual(await stato(), { autenticazioneAttiva: false, autenticato: true, utente: null });
    for (const percorso of ['/auth/google', '/auth/google/callback?code=x']) {
      assert.equal((await chiama(percorso)).headers.get('location'), '/', percorso);
    }
    // La difesa dalle altre origini resta anche senza login.
    assert.equal((await chiama('/api/config', { method: 'PUT', headers: { origin: 'https://altro.example.com' } })).status, 403);
  };
  delete process.env.GOOGLE_CLIENT_ID;
  await verifica();
  process.env.GOOGLE_CLIENT_ID = CLIENT_ID;
  await keytar.deletePassword('Timesheet-Fatturazione', 'oauth.googleClientSecret');
  await verifica();
  assert.deepEqual(guardia.violazioni, []);
});

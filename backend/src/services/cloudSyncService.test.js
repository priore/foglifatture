import { test, beforeEach, afterEach } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, readFile, writeFile, stat } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { setDataDir, readJson, writeJson, DATA_DIR } from '../lib/jsonStore.js';
import { creaFinto } from '../lib/cloudProviders.fake.js';
import { percorsoCambiato } from '../lib/cloudHook.js';
import { registraNumero, azzeraIdDispositivo } from './numerazioneService.js';
import {
  dipendenze, _azzera, avviaLogin, completaLogin, scegliArchivio, statoCloud, sincronizza,
  sincronizzaPrimaDiEmettere, disconnetti, riprendiCloud, remotoPerNumerazione, _dimenticaAccesso, segnaTuttoDaCaricare,
} from './cloudSyncService.js';
import { cloudCallback } from '../routes/cloudRoutes.js';

const CLI = 'a1b2c3d4-cliX';
let finto;
let segreti;
let dati;

beforeEach(async () => {
  const base = await mkdtemp(path.join(os.tmpdir(), 'cloud-'));
  process.env.FOGLIFATTURE_CLOUD_DIR = path.join(base, 'cloud');
  process.env.FOGLIFATTURE_ID_DISPOSITIVO = path.join(base, 'id.json');
  azzeraIdDispositivo();
  await _azzera();
  dati = path.join(base, 'dati');
  setDataDir(dati);
  finto = creaFinto('dropbox');
  segreti = new Map();
  dipendenze.http = finto.http;
  dipendenze.segreti = {
    getPassword: async (s, a) => segreti.get(a) ?? null,
    setPassword: async (s, a, v) => { segreti.set(a, v); },
    deletePassword: async (s, a) => segreti.delete(a),
  };
  dipendenze.puntaDati = async (dir) => { if (path.resolve(dir) === path.resolve(DATA_DIR)) throw new Error('Il percorso indicato è già quello attuale'); setDataDir(dir); }; // come apriArchivioEsistente
  dipendenze.clienti = () => ({ clientId: 'id-prova' });
});
afterEach(async () => { await _azzera(); });

const collega = async () => {
  await avviaLogin({ provider: 'dropbox' });
  return completaLogin({ codice: 'codice', senzaState: true });
};
const archivioLocale = async () => {
  await writeJson('config.json', { fornitore: { denominazione: 'Esempio Srl' } });
  await writeJson(`invoices/2026-01-${CLI}.json`, { numero: '1' });
};
const remoto = (p) => finto.file.get(p)?.dati.toString();

test('login a codice in sospeso: visibile nello stato finché non completato, anche con provider già collegato', async () => {
  assert.equal((await statoCloud()).codiceInAttesa, null);
  await avviaLogin({ provider: 'dropbox' });
  assert.equal((await statoCloud()).codiceInAttesa, 'dropbox');
  await completaLogin({ codice: 'codice', senzaState: true });
  assert.equal((await statoCloud()).codiceInAttesa, null);
  await avviaLogin({ provider: 'dropbox' }); // ricollegamento da collegato
  const s = await statoCloud();
  assert.equal(s.collegato, true);
  assert.equal(s.codiceInAttesa, 'dropbox');
});

test('login: provider disponibile, indirizzo di ritorno controllato, state verificato', async () => {
  dipendenze.clienti = () => ({ clientId: '' });
  await assert.rejects(avviaLogin({ provider: 'dropbox' }), /non è ancora disponibile/);
  dipendenze.clienti = () => ({ clientId: 'id-prova' });
  await assert.rejects(avviaLogin({ provider: 'dropbox', redirectUri: 'https://evil.example/api/cloud/callback' }), /non ammesso/);
  await assert.rejects(avviaLogin({ provider: 'onedrive' }), /indirizzo di ritorno/);
  dipendenze.http = creaFinto('onedrive').http;
  const { url, state } = await avviaLogin({ provider: 'onedrive', redirectUri: 'http://127.0.0.1:1969/api/cloud/callback' });
  assert.match(url, /code_challenge=/);
  await assert.rejects(completaLogin({ codice: 'c', state: 'sbagliato' }), /state/);
  assert.equal((await completaLogin({ codice: 'c', state })).connesso, true);
  assert.equal(segreti.get('cloud.onedrive.refreshToken'), 'refresh-valido');
});

test('carica: i dati locali vanno sul provider, la copia diventa la cartella dati', async () => {
  await archivioLocale();
  assert.equal((await collega()).remoto, 'vuoto');
  const stato = await scegliArchivio('carica');
  assert.equal(stato.archivio, true);
  assert.deepEqual([...finto.file.keys()].sort(), ['config.json', `invoices/2026-01-${CLI}.json`]);
  assert.match(await readFile(path.join(process.env.FOGLIFATTURE_CLOUD_DIR, 'copia', 'config.json'), 'utf-8'), /Esempio Srl/);
  assert.equal((await readJson('config.json')).fornitore.denominazione, 'Esempio Srl');
});

test('carica su dispositivo nuovo (senza dati locali) crea un archivio vuoto sul provider', async () => {
  assert.equal((await collega()).remoto, 'vuoto');
  assert.equal((await scegliArchivio('carica')).archivio, true);
  assert.deepEqual([...finto.file.keys()], ['config.json']);
});

test('carica rifiuta un provider non vuoto, apri rifiuta uno senza archivio', async () => {
  await archivioLocale();
  finto.scrivi('altro.txt', Buffer.from('x'));
  assert.equal((await collega()).remoto, 'estraneo');
  await assert.rejects(scegliArchivio('carica'), /già qualcosa/);
  await assert.rejects(scegliArchivio('apri'), /estranei/);
});

test('apri: scarica l\'archivio esistente nella copia locale', async () => {
  finto.scrivi('config.json', Buffer.from('{"fornitore":{"denominazione":"Altro dispositivo"}}'));
  finto.scrivi(`invoices/2026-02-${CLI}.json`, Buffer.from('{"numero":"7"}'));
  assert.equal((await collega()).remoto, 'archivio');
  await scegliArchivio('apri');
  assert.equal((await readJson('config.json')).fornitore.denominazione, 'Altro dispositivo');
  assert.equal((await readJson(`invoices/2026-02-${CLI}.json`)).numero, '7');
});

test('push: una scrittura locale arriva sul provider; pull: una modifica remota arriva in locale', async () => {
  await archivioLocale();
  await collega();
  await scegliArchivio('carica');
  await writeJson('timesheets/2026-01.json', { ore: 8 });
  assert.equal((await statoCloud()).inAttesa, 1);
  await sincronizza();
  assert.equal(remoto('timesheets/2026-01.json'), JSON.stringify({ ore: 8 }, null, 2));
  assert.equal((await statoCloud()).inAttesa, 0);

  finto.scrivi('timesheets/2026-02.json', Buffer.from('{"ore":4}'));
  await sincronizza();
  assert.equal((await readJson('timesheets/2026-02.json')).ore, 4);
});

test('conflitto: file modificato qui e sul provider, vince il provider e la copia locale resta in conflitti/', async () => {
  await archivioLocale();
  await collega();
  await scegliArchivio('carica');
  await writeJson('timesheets/2026-01.json', { ore: 8 });
  finto.scrivi('timesheets/2026-01.json', Buffer.from('{"ore":99}'));
  const stato = await sincronizza();
  assert.equal((await readJson('timesheets/2026-01.json')).ore, 99);
  assert.equal(stato.conflitti.length, 1);
  const salvata = await readJson(stato.conflitti[0]);
  assert.equal(salvata.ore, 8);
  assert.equal(stato.inAttesa, 0);
});

test('due conflitti nello stesso millisecondo: due copie distinte, nessuna sovrascritta', async (t) => {
  await archivioLocale();
  await collega();
  await scegliArchivio('carica');
  t.mock.method(Date, 'now', () => 1_800_000_000_000); // orologio fermo: la collisione è certa
  let stato;
  for (const ore of [1, 2]) {
    await writeJson('timesheets/2026-01.json', { ore });
    finto.scrivi('timesheets/2026-01.json', Buffer.from(`{"ore":${ore + 90}}`));
    stato = await sincronizza();
  }
  assert.equal(new Set(stato.conflitti).size, 2);
  assert.deepEqual(await Promise.all(stato.conflitti.map(async (c) => (await readJson(c)).ore)), [1, 2]);
});

test('conflitti: 3 copie per file, le più vecchie si eliminano; i file rigenerabili non ne lasciano', async () => {
  await archivioLocale();
  await collega();
  await scegliArchivio('carica');
  let primo;
  for (let i = 0; i < 5; i++) {
    await writeJson('timesheets/2026-01.json', { ore: i });
    await writeJson('fonti-cambiate.json', { i });
    finto.scrivi('timesheets/2026-01.json', Buffer.from(`{"ore":${1000 + i}}`));
    finto.scrivi('fonti-cambiate.json', Buffer.from(`{"i":${1000 + i}}`));
    const s = await sincronizza();
    primo ??= s.conflitti[0];
  }
  const stato = await statoCloud();
  assert.equal(stato.conflitti.length, 3);
  assert.ok(stato.conflitti.every((c) => c.startsWith('conflitti/timesheets/')));
  await assert.rejects(stat(path.join(process.env.FOGLIFATTURE_CLOUD_DIR, 'copia', ...primo.split('/'))));
});

test('offline: lo stato riporta l\'errore, le scritture restano in coda, l\'emissione è bloccata', async () => {
  await archivioLocale();
  await collega();
  await scegliArchivio('carica');
  dipendenze.http = async () => { throw new TypeError('fetch failed'); };
  await writeJson('timesheets/2026-01.json', { ore: 8 });
  const stato = await sincronizza();
  assert.match(stato.errore, /non riuscita/);
  assert.equal(stato.inAttesa, 1);
  await assert.rejects(sincronizzaPrimaDiEmettere(), /Emissione bloccata/);
});

test('token revocato: stato disconnesso, emissione rifiutata, ricollegando si riprende dalla coda', async () => {
  await archivioLocale();
  await collega();
  await scegliArchivio('carica');
  segreti.set('cloud.dropbox.refreshToken', 'revocato');
  _dimenticaAccesso();
  await writeJson('timesheets/2026-01.json', { ore: 8 });
  const stato = await sincronizza();
  assert.equal(stato.connesso, false);
  assert.match(stato.errore, /ricollega/);
  await assert.rejects(registraNumero(1, { anno: 2026, mese: 1, clienteId: CLI }), /disconnesso/);

  const riconnesso = await collega();
  assert.equal(riconnesso.archivio, true);
  assert.equal(riconnesso.inAttesa, 1);
  await sincronizza();
  assert.ok(remoto('timesheets/2026-01.json'));
});

const collegatoConArchivio = async () => {
  await archivioLocale();
  await collega();
  await scegliArchivio('carica');
  await sincronizza();
  _dimenticaAccesso();
};

test('senza client id (avvio non ancora configurato) il cloud non si disconnette', async () => {
  await collegatoConArchivio();
  dipendenze.clienti = () => ({ clientId: '' });
  const stato = await sincronizza();
  assert.equal(stato.connesso, true);
  assert.match(stato.errore, /non riuscita/);
  dipendenze.clienti = () => ({ clientId: 'id-prova' });
  assert.equal((await sincronizza()).errore, null);
});

test('senza client id per molti giri: nessun rifiuto contato, resta collegato', async () => {
  await collegatoConArchivio();
  dipendenze.clienti = () => ({ clientId: '' });
  for (let i = 0; i < 5; i += 1) assert.equal((await sincronizza()).connesso, true);
  const salvato = JSON.parse(await readFile(path.join(process.env.FOGLIFATTURE_CLOUD_DIR, 'stato.json'), 'utf-8'));
  assert.equal(salvato.rifiuti ?? 0, 0);
});

test('refresh token illeggibile (Keychain non pronto): errore temporaneo; assente: disconnesso', async () => {
  await collegatoConArchivio();
  const leggi = dipendenze.segreti.getPassword;
  dipendenze.segreti.getPassword = async () => { throw new Error('EKEYCHAIN'); };
  assert.equal((await sincronizza()).connesso, true);
  dipendenze.segreti.getPassword = leggi;
  assert.equal((await sincronizza()).errore, null);
  segreti.clear();
  _dimenticaAccesso();
  assert.equal((await sincronizza()).connesso, false);
});

test('access token scaduto in anticipo (401): rinnovo e nuovo tentativo, resta collegato', async () => {
  await collegatoConArchivio();
  await sincronizza(); // access token in cache
  const originale = dipendenze.http;
  let rifiutato = false;
  dipendenze.http = async (url, init) => {
    if (!rifiutato && !url.endsWith('/token')) { rifiutato = true; return new Response('', { status: 401 }); }
    return originale(url, init);
  };
  const stato = await sincronizza();
  assert.equal(rifiutato, true);
  assert.equal(stato.connesso, true);
  assert.equal(stato.errore, null);
});

test('riavvio con disconnessione salvata: un solo nuovo tentativo, che riesce se il token è valido', async () => {
  await collegatoConArchivio();
  const disconnettiSalvato = async () => {
    await _azzera();
    const file = path.join(process.env.FOGLIFATTURE_CLOUD_DIR, 'stato.json');
    await writeFile(file, JSON.stringify({ ...JSON.parse(await readFile(file, 'utf-8')), connesso: false }));
  };
  await disconnettiSalvato();
  await riprendiCloud();
  assert.equal((await sincronizza()).connesso, true);

  await disconnettiSalvato();
  segreti.set('cloud.dropbox.refreshToken', 'revocato');
  await riprendiCloud();
  assert.equal((await sincronizza()).connesso, false);
  await riprendiCloud(); // stesso processo: nessun altro tentativo
  assert.equal((await statoCloud()).connesso, false);
});

test('rinnovo rifiutato di continuo (non revoca): dopo tre volte, anche tra riavvii, si chiede di ricollegare', async () => {
  await collegatoConArchivio();
  const originale = dipendenze.http;
  let stato500 = true;
  dipendenze.http = async (url, init) => {
    if (!url.endsWith('/token')) return originale(url, init);
    return stato500 ? new Response('{}', { status: 500 }) : new Response('{"error":"invalid_client"}', { status: 400 });
  };
  for (let i = 0; i < 4; i += 1) assert.equal((await sincronizza()).connesso, true); // guasto del server: non conta
  stato500 = false;
  assert.equal((await sincronizza()).connesso, true);
  assert.equal((await sincronizza()).connesso, true);
  await _azzera(); // riavvio: il conteggio è salvato
  assert.equal((await sincronizza()).connesso, false);
  dipendenze.http = originale;
  assert.equal((await collega()).connesso, true);
});

test('un rinnovo riuscito azzera il conteggio dei rifiuti', async () => {
  await collegatoConArchivio();
  const originale = dipendenze.http;
  const rifiuta = async (url, init) => (url.endsWith('/token') ? new Response('{"error":"invalid_request"}', { status: 400 }) : originale(url, init));
  for (let giro = 0; giro < 2; giro += 1) {
    dipendenze.http = rifiuta;
    await sincronizza(); await sincronizza();
    dipendenze.http = originale;
    assert.equal((await sincronizza()).connesso, true);
    _dimenticaAccesso();
  }
});

for (const nome of ['dropbox', 'onedrive', 'google']) {
  test(`${nome}: ricollegando con un altro account si rifiuta, senza toccare token e stato`, async () => {
    finto = creaFinto(nome);
    dipendenze.http = finto.http;
    const entra = async () => {
      const { state } = await avviaLogin({ provider: nome, redirectUri: 'http://127.0.0.1:1970/api/cloud/callback' });
      return completaLogin({ codice: 'c', state });
    };
    await archivioLocale();
    await entra();
    await scegliArchivio('carica');
    await writeJson('timesheets/2026-01.json', { ore: 8 });
    segreti.set(`cloud.${nome}.refreshToken`, 'precedente');
    finto.account = 'account-2';
    await assert.rejects(entra(), /account diverso/);
    assert.equal(segreti.get(`cloud.${nome}.refreshToken`), 'precedente');
    assert.equal((await statoCloud()).inAttesa, 1);
    finto.account = 'account-1';
    const s = await entra();
    assert.equal(s.connesso, true);
    assert.equal(s.archivio, true);
  });
}

for (const nome of ['dropbox', 'onedrive', 'google']) {
  test(`${nome}: stato salvato senza account (versione precedente): si annota al primo giro, poi si controlla`, async () => {
    finto = creaFinto(nome);
    dipendenze.http = finto.http;
    const entra = async () => {
      const { state } = await avviaLogin({ provider: nome, redirectUri: 'http://127.0.0.1:1970/api/cloud/callback' });
      return completaLogin({ codice: 'c', state });
    };
    await archivioLocale();
    await entra();
    await scegliArchivio('carica');
    await sincronizza();
    await _azzera();
    const file = path.join(process.env.FOGLIFATTURE_CLOUD_DIR, 'stato.json');
    const { account, ...vecchio } = JSON.parse(await readFile(file, 'utf-8'));
    assert.ok(account);
    await writeFile(file, JSON.stringify(vecchio));
    await sincronizza();
    finto.account = 'account-2';
    await assert.rejects(entra(), /account diverso/);
    assert.match((await statoCloud()).erroreLogin, /account diverso/);
    finto.account = 'account-1';
    assert.equal((await entra()).erroreLogin, null);
  });
}

test('Dropbox senza permesso sull\'account: il controllo si salta e non scollega', async () => {
  await collegatoConArchivio();
  await _azzera();
  const file = path.join(process.env.FOGLIFATTURE_CLOUD_DIR, 'stato.json');
  const { account, ...vecchio } = JSON.parse(await readFile(file, 'utf-8'));
  await writeFile(file, JSON.stringify(vecchio));
  const originale = dipendenze.http;
  let richieste = 0;
  dipendenze.http = async (url, init) => {
    if (!url.endsWith('/users/get_current_account')) return originale(url, init);
    richieste += 1;
    return new Response('{"error_summary":"missing_scope/"}', { status: 401 });
  };
  for (let i = 0; i < 3; i += 1) {
    const s = await sincronizza();
    assert.equal(s.connesso, true);
    assert.equal(s.errore, null);
  }
  assert.equal(richieste, 2); // una sola ricerca per processo (con il suo unico nuovo tentativo)
});

test('richieste contemporanee con il rinnovo rifiutato: un solo POST e un solo rifiuto contato', async () => {
  await collegatoConArchivio();
  const remoti = await remotoPerNumerazione();
  const originale = dipendenze.http;
  let rinnovi = 0;
  dipendenze.http = async (url, init) => {
    if (!url.endsWith('/token')) return originale(url, init);
    rinnovi += 1;
    await new Promise((ok) => setTimeout(ok, 20));
    return new Response('{"error":"invalid_request"}', { status: 400 });
  };
  const esiti = await Promise.allSettled([1, 2, 3, 4].map(() => remoti.leggi('config.json')));
  assert.equal(esiti.filter((e) => e.status === 'rejected').length, 4);
  assert.equal(rinnovi, 1);
  assert.equal((await statoCloud()).connesso, true);
  dipendenze.http = originale;
  await remoti.leggi('config.json'); // il rinnovo fallito non resta in cache
});

for (const [nome, risposta] of [['onedrive', {}], ['google', { user: {} }]]) {
  test(`${nome}: account non restituito dal provider, si chiede di riprovare senza dire che è diverso`, async () => {
    finto = creaFinto(nome);
    dipendenze.http = finto.http;
    const entra = async () => {
      const { state } = await avviaLogin({ provider: nome, redirectUri: 'http://127.0.0.1:1970/api/cloud/callback' });
      return completaLogin({ codice: 'c', state });
    };
    await archivioLocale();
    await entra();
    await scegliArchivio('carica');
    await sincronizza();
    segreti.set(`cloud.${nome}.refreshToken`, 'precedente');
    dipendenze.http = async (url, init) => (/approot$|drive\/v3\/about\?/.test(url) ? Response.json(risposta) : finto.http(url, init));
    await assert.rejects(entra(), /Impossibile verificare/);
    assert.equal(segreti.get(`cloud.${nome}.refreshToken`), 'precedente');
    dipendenze.http = finto.http;
    assert.equal((await entra()).connesso, true);
  });
}

// Ferma la prossima chiamata che passa da `attendi` finché il test non la lascia andare.
const cancello = () => {
  let apri; let arrivata;
  const aperto = new Promise((ok) => { apri = ok; });
  const raggiunto = new Promise((ok) => { arrivata = ok; });
  return { apri, raggiunto, attendi: async () => { arrivata(); await aperto; } };
};
const pausa = () => new Promise((ok) => setTimeout(ok, 20));

// Rinnovo che ruota il token, fermato mentre lo scrive nel Keychain (oltre il controllo sullo stato sostituito).
const rinnovoFermoInScrittura = async () => {
  await collegatoConArchivio();
  const remoti = await remotoPerNumerazione();
  const keychain = cancello();
  const salva = dipendenze.segreti.setPassword;
  dipendenze.segreti.setPassword = async (s, a, v) => { if (v === 'ruotato') await keychain.attendi(); await salva(s, a, v); };
  dipendenze.http = async (url, init) => (url.endsWith('/token') && String(init.body).includes('grant_type=refresh_token')
    ? Response.json({ access_token: 'tok', refresh_token: 'ruotato', expires_in: 3600 })
    : finto.http(url, init));
  const lettura = remoti.leggi('config.json').catch(() => {});
  await keychain.raggiunto;
  return { keychain, lettura };
};

test('scollega mentre un rinnovo sta salvando il token ruotato: nessun token resta salvato', async () => {
  const { keychain, lettura } = await rinnovoFermoInScrittura();
  const scollega = disconnetti();
  await pausa();
  keychain.apri();
  await Promise.all([lettura, scollega]);
  await pausa();
  assert.equal(segreti.size, 0);
  assert.equal((await statoCloud()).collegato, false);
});

test('ricollegamento mentre un rinnovo vecchio sta salvando il token: resta quello nuovo', async () => {
  const { keychain, lettura } = await rinnovoFermoInScrittura();
  const login = collega();
  await pausa();
  keychain.apri();
  await Promise.all([lettura, login]);
  await pausa();
  assert.equal(segreti.get('cloud.dropbox.refreshToken'), 'refresh-valido');
  assert.equal((await statoCloud()).connesso, true);
});

test('ricollegamento mentre un rinnovo vecchio sta per essere rifiutato: resta collegato col token nuovo', async () => {
  await collegatoConArchivio();
  const remoti = await remotoPerNumerazione();
  const rete = cancello();
  dipendenze.http = async (url, init) => {
    if (!url.endsWith('/token') || !String(init.body).includes('grant_type=refresh_token')) return finto.http(url, init);
    await rete.attendi();
    return new Response('{"error":"invalid_grant"}', { status: 400 });
  };
  const lettura = remoti.leggi('config.json').catch(() => {});
  await rete.raggiunto;
  const login = collega();
  await pausa();
  rete.apri();
  await Promise.all([lettura, login]);
  assert.equal((await statoCloud()).connesso, true);
  assert.equal(segreti.get('cloud.dropbox.refreshToken'), 'refresh-valido');
});

test('rinnovo partito mentre il nuovo login sta salvando: il suo esito non tocca lo stato nuovo', async () => {
  await collegatoConArchivio();
  const remoti = await remotoPerNumerazione();
  const keychain = cancello();
  const rete = cancello();
  const salva = dipendenze.segreti.setPassword;
  dipendenze.segreti.setPassword = async (s, a, v) => { await keychain.attendi(); await salva(s, a, v); };
  dipendenze.http = async (url, init) => {
    if (!url.endsWith('/token') || !String(init.body).includes('grant_type=refresh_token')) return finto.http(url, init);
    await rete.attendi();
    return Response.json({ access_token: 'vecchio', refresh_token: 'ruotato-vecchio', expires_in: 3600 });
  };
  const login = collega();
  await keychain.raggiunto; // il login è oltre l'attesa dei rinnovi in volo
  _dimenticaAccesso();
  const lettura = remoti.leggi('config.json').then(() => 'ok', (e) => e.message);
  await rete.raggiunto;
  keychain.apri();
  await login;
  rete.apri();
  assert.match(await lettura, /Collegamento cambiato/);
  assert.equal(segreti.get('cloud.dropbox.refreshToken'), 'refresh-valido');
  assert.equal((await statoCloud()).connesso, true);
});

test('consenso negato nel browser: il motivo arriva a chi attende; uno state estraneo non interrompe', async () => {
  const { state } = await avviaLogin({ provider: 'dropbox' });
  const res = { status() { return this; }, type() { return this; }, send() { return this; } };
  await cloudCallback({ query: { error: 'access_denied', state: 'estraneo' } }, res);
  assert.equal((await statoCloud()).erroreLogin, null);
  await cloudCallback({ query: { error: 'access_denied', state } }, res);
  const s = await statoCloud();
  assert.match(s.erroreLogin, /non è stata concessa/);
  assert.equal(s.codiceInAttesa, null);
});

test('login non valido (state estraneo) non registra un errore di login', async () => {
  await avviaLogin({ provider: 'dropbox' });
  await assert.rejects(completaLogin({ codice: 'c', state: 'estraneo' }), /state/);
  assert.equal((await statoCloud()).erroreLogin, null);
});

test('rinnovo rifiutato con account ancora ignoto: conta una volta per giro', async () => {
  await collegatoConArchivio();
  await _azzera();
  const file = path.join(process.env.FOGLIFATTURE_CLOUD_DIR, 'stato.json');
  const { account, ...vecchio } = JSON.parse(await readFile(file, 'utf-8'));
  await writeFile(file, JSON.stringify(vecchio));
  const originale = dipendenze.http;
  dipendenze.http = async (url, init) => (url.endsWith('/token') ? new Response('{"error":"invalid_client"}', { status: 400 }) : originale(url, init));
  assert.equal((await sincronizza()).connesso, true);
  assert.equal(JSON.parse(await readFile(file, 'utf-8')).rifiuti, 1);
});

test('numerazione: il registro si scrive sul provider con la rev, due dispositivi non prendono lo stesso numero', async () => {
  await archivioLocale();
  await collega();
  await scegliArchivio('carica');
  await registraNumero(1, { anno: 2026, mese: 1, clienteId: CLI });
  assert.equal(JSON.parse(remoto('numerazione.json')).numeri['1'].clienteId, CLI);
  assert.equal((await readJson('numerazione.json')).ultimoNumero, 1);

  // Un altro dispositivo prende il 2 mentre questo sta per prenderlo: la scrittura condizionale fallisce, si rilegge.
  let primoGiro = true;
  finto.dopoLettura = (p) => {
    if (p !== 'numerazione.json' || !primoGiro) return;
    primoGiro = false;
    const registro = JSON.parse(remoto('numerazione.json'));
    registro.numeri['2'] = { anno: 2026, mese: 1, clienteId: 'altro-cliente', idDispositivo: 'B', data: 'x' };
    registro.ultimoNumero = 2;
    finto.scrivi('numerazione.json', Buffer.from(JSON.stringify(registro)));
  };
  await assert.rejects(registraNumero(2, { anno: 2026, mese: 1, clienteId: CLI }), /già prenotato/);
  const registro = JSON.parse(remoto('numerazione.json'));
  assert.equal(registro.numeri['2'].clienteId, 'altro-cliente');
  await registraNumero(3, { anno: 2026, mese: 1, clienteId: CLI });
  assert.deepEqual(Object.keys(JSON.parse(remoto('numerazione.json')).numeri), ['1', '2', '3']);
});

test('numerazione: lo stesso documento è idempotente anche sul provider', async () => {
  await archivioLocale();
  await collega();
  await scegliArchivio('carica');
  await registraNumero(1, { anno: 2026, mese: 1, clienteId: CLI });
  const rev = finto.file.get('numerazione.json').rev;
  await registraNumero(1, { anno: 2026, mese: 1, clienteId: CLI });
  assert.equal(finto.file.get('numerazione.json').rev, rev);
});

test('disconnetti: segreti cancellati, la copia resta la cartella dati ma non si sincronizza più', async () => {
  await archivioLocale();
  await collega();
  await scegliArchivio('carica');
  assert.equal((await disconnetti()).collegato, false);
  assert.equal(segreti.size, 0);
  assert.equal((await statoCloud()).collegato, false);
  await writeJson('timesheets/2026-03.json', { ore: 1 });
  await sincronizza();
  assert.equal(remoto('timesheets/2026-03.json'), undefined);
  // Al riavvio la copia resta la cartella dati.
  await _azzera();
  setDataDir(dati);
  assert.equal(await riprendiCloud(), path.join(process.env.FOGLIFATTURE_CLOUD_DIR, 'copia'));
  assert.equal((await readJson('config.json')).fornitore.denominazione, 'Esempio Srl');
});

test('riprendiCloud: senza archivio cloud non cambia nulla', async () => {
  assert.equal(await riprendiCloud(), null);
});

test('callback: lo state è obbligatorio, il codice incollato non vale per un login con indirizzo di ritorno', async () => {
  const { state } = await avviaLogin({ provider: 'onedrive', redirectUri: 'http://localhost:1969/api/cloud/callback' });
  dipendenze.http = creaFinto('onedrive').http;
  await assert.rejects(completaLogin({ codice: 'c' }), /state/);
  await assert.rejects(completaLogin({ codice: 'c', state: '' }), /state/);
  await assert.rejects(completaLogin({ codice: 'c', senzaState: true }), /state/);
  assert.equal((await completaLogin({ codice: 'c', state })).connesso, true);
});

test('carica copia anche i file non JSON nella nuova cartella dati, ma sul provider vanno solo i JSON', async () => {
  await archivioLocale();
  const { mkdir, writeFile } = await import('node:fs/promises');
  await mkdir(path.join(dati, 'ricevute-sdi'), { recursive: true });
  await writeFile(path.join(dati, 'ricevute-sdi', 'IT01_RC_001.xml'), '<ricevuta/>');
  await collega();
  await scegliArchivio('carica');
  assert.equal(await readFile(path.join(process.env.FOGLIFATTURE_CLOUD_DIR, 'copia', 'ricevute-sdi', 'IT01_RC_001.xml'), 'utf-8'), '<ricevuta/>');
  assert.equal([...finto.file.keys()].some((k) => k.endsWith('.xml')), false);
});

test('scollega, ricollega e scegli un provider non vuoto: i dati in uso restano intatti', async () => {
  await archivioLocale();
  await collega();
  await scegliArchivio('carica');
  await disconnetti();
  finto.file.clear();
  finto.scrivi('altro.txt', Buffer.from('x'));
  const stato = await collega();
  assert.equal(stato.remoto, 'estraneo');
  await assert.rejects(scegliArchivio('carica'), /già qualcosa/);
  await assert.rejects(scegliArchivio('apri'), /estranei/);
  assert.equal((await readJson('config.json')).fornitore.denominazione, 'Esempio Srl');
  // Dopo il nuovo login il puntatore alla copia non si perde.
  await _azzera();
  setDataDir(dati);
  assert.equal(await riprendiCloud(), path.join(process.env.FOGLIFATTURE_CLOUD_DIR, 'copia'));
});

test('carica da una copia già in uso (dopo scollegamento) su un provider vuoto: i dati passano nella copia nuova', async () => {
  await archivioLocale();
  await collega();
  await scegliArchivio('carica');
  await disconnetti();
  finto.file.clear();
  await collega();
  await scegliArchivio('carica');
  assert.equal((await readJson('config.json')).fornitore.denominazione, 'Esempio Srl');
  assert.ok(remoto('config.json'));
});

test('lo stato dice quali provider sono disponibili in questa build', async () => {
  dipendenze.clienti = (p) => ({ clientId: p === 'dropbox' ? 'x' : '' });
  const { disponibili } = await statoCloud();
  assert.deepEqual(disponibili, { dropbox: true, onedrive: false, google: false });
});

test('dati di prova in uso: login e scelta archivio rifiutati, poi di nuovo liberi', async () => {
  globalThis.__cloudBloccato = true;
  try {
    await assert.rejects(avviaLogin({ provider: 'dropbox' }), /modalità dimostrativa/);
    await assert.rejects(scegliArchivio('carica'), /modalità dimostrativa/);
  } finally { delete globalThis.__cloudBloccato; }
  await avviaLogin({ provider: 'dropbox' });
});

test('scollegato e dati spostati altrove: il riavvio non rimette la cartella dati sulla copia', async () => {
  await archivioLocale();
  await collega();
  await scegliArchivio('carica');
  await disconnetti();
  const altrove = path.join(path.dirname(dati), 'altrove');
  setDataDir(altrove);
  await percorsoCambiato(altrove);
  await _azzera();
  assert.equal(await riprendiCloud(), null);
  assert.equal(path.resolve(DATA_DIR), path.resolve(altrove));
});

test('scollegato e dati ancora sulla copia: il riavvio la mantiene come cartella dati', async () => {
  await archivioLocale();
  await collega();
  await scegliArchivio('carica');
  await disconnetti();
  await percorsoCambiato(DATA_DIR);
  await _azzera();
  assert.ok((await riprendiCloud()).endsWith('copia'));
});

test('carica: dati.percorso (percorso locale del computer) non va sul provider né nella copia', async () => {
  await writeJson('config.json', { fornitore: { denominazione: 'Esempio Srl' }, dati: { percorso: '/home/esempio/Dropbox/FogliFatture' } });
  await collega();
  await scegliArchivio('carica');
  assert.equal(JSON.parse(remoto('config.json')).dati.percorso, undefined);
  assert.equal(JSON.parse(await readFile(path.join(DATA_DIR, 'config.json'), 'utf-8')).dati.percorso, undefined);
  assert.equal(JSON.parse(remoto('config.json')).fornitore.denominazione, 'Esempio Srl');
});

test('dopo il ripristino di un backup tutti i JSON risultano da caricare sul provider', async () => {
  await archivioLocale();
  await collega();
  await scegliArchivio('carica');
  // file scritti senza passare da jsonStore, come fa il ripristino
  const { writeFile } = await import('node:fs/promises');
  await writeFile(path.join(DATA_DIR, 'config.json'), JSON.stringify({ fornitore: { denominazione: 'Ripristinata Srl' } }));
  await segnaTuttoDaCaricare();
  await sincronizza();
  assert.match(remoto('config.json'), /Ripristinata/);
});

test('rete che cade a metà del caricamento: i dati in uso restano quelli di prima e si può riprovare', async () => {
  await archivioLocale();
  await collega();
  const http = dipendenze.http;
  let chiamate = 0;
  dipendenze.http = async (...a) => { if (++chiamate > 2) throw new TypeError('fetch failed'); return http(...a); };
  await assert.rejects(scegliArchivio('carica'));
  assert.equal(path.resolve(DATA_DIR), path.resolve(dati));
  assert.equal((await readJson('config.json')).fornitore.denominazione, 'Esempio Srl');
  assert.equal((await statoCloud()).archivio, false);
  // Rete tornata: la stessa operazione riesce (il provider può aver ricevuto file parziali).
  dipendenze.http = http;
  finto.file.clear();
  await scegliArchivio('carica');
  assert.ok(remoto('config.json'));
});

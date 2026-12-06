// Archivio su Dropbox, OneDrive o Google Drive: copia locale + sincronizzazione.
// `jsonStore` continua a leggere e scrivere file locali (DATA_DIR punta alla copia); qui si allinea la copia al
// provider. Un solo servizio, eseguito da Node sul desktop e da core.js negli ambienti embedded.
//   - Pull: ogni file con rev diversa dal provider si scarica; se era stato modificato anche qui, vince il provider e
//     la versione locale resta in `conflitti/` (mai persa in silenzio).
//   - Push: solo i file scritti da jsonStore (hook `setDopoScrittura`), «l'ultima scrittura vince».
//   - `numerazione.json` NON passa dal push: lo scrive registraNumero direttamente sul provider con la
//     precondizione sulla rev, così due dispositivi non ottengono lo stesso numero.
// Il refresh token sta nel Keychain; provider e stato di sincronizzazione in un file
// locale del dispositivo, FUORI dall'archivio (backend/.cloud/, in .gitignore).
import { randomBytes } from 'node:crypto';
import { readFile, writeFile, mkdir, readdir, rename, stat, rm } from 'node:fs/promises';
import path from 'node:path';
import keytar from 'keytar';
import { setDataDir, setDopoScrittura, DATA_DIR } from '../lib/jsonStore.js';
import { creaProvider, pkce, ConflittoRev, NonAutorizzato, ErroreCloud } from '../lib/cloudProviders.js';
import { apriArchivioEsistente } from './configService.js';
import { clientCloud } from '../lib/cloudClients.js';
import { impostaCloud, impostaDopoCambioPercorso } from '../lib/cloudHook.js';
import { logger } from '../lib/logger.js';

const KEYTAR_SERVICE = 'Timesheet-Fatturazione';
export const PROVIDER_CLOUD = ['dropbox', 'onedrive', 'google'];
export const FILE_NUMERAZIONE = 'numerazione.json';
const INTERVALLO_MS = 60_000;
const ATTESA_PUSH_MS = 5_000;
// Rinnovi di fila rifiutati dal provider (400/401, non revoca) dopo i quali si chiede di ricollegare: non passa da solo.
const MAX_RIFIUTI_RINNOVO = 3;
const MAX_COPIE_CONFLITTO = 3; // rotazione per file: le copie più vecchie in `conflitti/` si eliminano
const RIGENERABILI = /^(fonti-|monitoraggio-)[^/]*\.json$/; // stato del monitoraggio fonti: lo rigenera l'app, nessuna copia da conservare
const REDIRECT_AMMESSO = /^http:\/\/(127\.0\.0\.1|localhost):\d+\/api\/cloud\/callback$/;

// Sostituibili: i test usano un fetch finto e un Keychain in memoria; gli ambienti embedded spostano il puntatore ai dati.
export const dipendenze = {
  http: (...a) => globalThis.fetch(...a),
  segreti: keytar,
  puntaDati: (dir) => apriArchivioEsistente(dir, { copiaCloud: true }),
  clienti: clientCloud,
};

const disponibili = () => Object.fromEntries(PROVIDER_CLOUD.map((p) => [p, Boolean(dipendenze.clienti(p).clientId)]));

function cartellaBase() {
  return process.env.FOGLIFATTURE_CLOUD_DIR || globalThis.__cloudBase
    || path.join(import.meta.dirname, '..', '..', '.cloud');
}
const fileStato = () => path.join(cartellaBase(), 'stato.json');
const cartellaCopia = () => path.join(cartellaBase(), 'copia');

let stato = null; // { provider, archivio: bool, revs: {}, sporchi: [], conflitti: [], ultimaSync, errore, connesso }
let login = null; // login in corso: { provider, verifier, state, redirectUri, ts }
let erroreLogin = null; // motivo dell'ultimo login non riuscito: chi attende il ritorno dal browser lo mostra
let accesso = null; // { token, scadenzaMs }
let accountCercato = false;
let rinnovoInCorso = null; // un solo rinnovo alla volta: chi arriva intanto aspetta lo stesso esito
let remotoCache = null;
let timer = null;
let attesa = null;
let codaSync = Promise.resolve();

// ---- stato locale ----
async function caricaStato() {
  if (stato) return stato;
  try {
    stato = JSON.parse(await readFile(fileStato(), 'utf-8'));
  } catch (err) {
    if (err.code !== 'ENOENT') throw err;
  }
  return stato;
}

let codaScrittura = Promise.resolve();
function salvaStato() {
  const scrivi = async () => {
    if (!stato) return;
    await mkdir(cartellaBase(), { recursive: true });
    await writeFile(fileStato(), JSON.stringify(stato, null, 2), 'utf-8');
  };
  codaScrittura = codaScrittura.then(scrivi, scrivi);
  return codaScrittura;
}

// Solo per i test: scarta il token d'accesso in cache, il prossimo uso rinnova col refresh token.
export function _dimenticaAccesso() { accesso = null; }

// Solo per i test: attende i lavori in corso e dimentica lo stato in memoria (il file si rilegge).
export async function _azzera() {
  await Promise.all([codaSync, codaScrittura]);
  ritentato = false; erroreLogin = null; accountCercato = false;
  stato = null; login = null; rinnovoInCorso = null; accesso = null; remotoCache = null; codaSync = Promise.resolve();
  clearInterval(timer); clearTimeout(attesa); timer = null; attesa = null;
  setDopoScrittura(null);
}

const account = (provider, nome) => `cloud.${provider}.${nome}`;
const segreto = (provider, nome) => dipendenze.segreti.getPassword(KEYTAR_SERVICE, account(provider, nome));
const salvaSegreto = (provider, nome, valore) => dipendenze.segreti.setPassword(KEYTAR_SERVICE, account(provider, nome), valore);

// Il token d'accesso dura poco: si rinnova col refresh token quando manca un minuto alla scadenza.
async function tokenAccesso({ rinnova = false } = {}) {
  if (!rinnova && accesso && accesso.scadenzaMs - Date.now() > 60_000) return accesso.token;
  // Condiviso: più richieste insieme valgono un solo rinnovo, quindi anche un solo rifiuto contato.
  if (!rinnovoInCorso) {
    const questo = rinnovaToken().finally(() => { if (rinnovoInCorso === questo) rinnovoInCorso = null; });
    rinnovoInCorso = questo;
  }
  return rinnovoInCorso;
}

const attendiRinnovo = () => rinnovoInCorso?.catch(() => {});

async function rinnovaToken() {
  const mio = stato; // un nuovo login o uno scollegamento sostituiscono lo stato: l'esito di un rinnovo vecchio non lo tocca
  // Errore temporaneo, non una revoca: senza client_id il provider rifiuterebbe il rinnovo.
  if (!dipendenze.clienti(stato.provider).clientId) throw new Error('Identificativi dell\'app cloud non disponibili');
  const refresh = await segreto(mio.provider, 'refreshToken');
  if (!refresh) throw new NonAutorizzato('Refresh token assente');
  try {
    const t = await (await providerAuth()).rinnova(refresh);
    if (stato !== mio) throw new Error('Collegamento cambiato durante il rinnovo');
    if (t.refreshToken && t.refreshToken !== refresh) await salvaSegreto(mio.provider, 'refreshToken', t.refreshToken);
    accesso = { token: t.accessToken, scadenzaMs: t.scadenzaMs };
    if (mio.rifiuti) { mio.rifiuti = 0; await salvaStato(); }
    return accesso.token;
  } catch (err) {
    if (stato !== mio) throw err;
    let errore = err;
    if (err instanceof ErroreCloud && (err.status === 400 || err.status === 401)) {
      mio.rifiuti = (mio.rifiuti ?? 0) + 1; // salvato: vale anche tra avvii brevi dell'app
      if (mio.rifiuti >= MAX_RIFIUTI_RINNOVO) errore = new NonAutorizzato(err.message);
      await salvaStato();
    }
    if (errore instanceof NonAutorizzato) { mio.connesso = false; await salvaStato(); }
    throw errore;
  }
}

async function providerAuth() {
  return creaProvider(stato.provider, {
    ...dipendenze.clienti(stato.provider),
    http: (...a) => dipendenze.http(...a), token: tokenAccesso,
  });
}
async function provider() {
  return remotoCache ??= await providerAuth();
}

// Chi ospita il servizio imposta `globalThis.__cloudBloccato` quando i dati in uso sono di prova: collegare un archivio vero li
// copierebbe sul provider, o scriverebbe sui dati veri con l'app ancora in prova.
function controllaNonBloccato() {
  if (globalThis.__cloudBloccato) throw new Error('Con la modalità dimostrativa attiva non si può collegare un archivio cloud: esci dalla modalità dimostrativa e riprova');
}

// ---- login OAuth (PKCE) ----
// `redirectUri` assente: flusso a codice senza redirect (Dropbox mostra il codice, l'utente lo incolla).
// Il client ID è quello dell'app dello sviluppatore (cloudClients.js): l'utente fa solo il login al suo account.
export async function avviaLogin({ provider: nome, redirectUri }) {
  controllaNonBloccato();
  if (!PROVIDER_CLOUD.includes(nome)) throw new Error('Provider non valido');
  const cliente = dipendenze.clienti(nome);
  if (!cliente.clientId) throw new Error('Questo provider non è ancora disponibile in questa versione dell\'app');
  if (redirectUri && !REDIRECT_AMMESSO.test(redirectUri)) throw new Error('Indirizzo di ritorno non ammesso');
  if (!redirectUri && nome !== 'dropbox') throw new Error('Questo provider richiede l\'indirizzo di ritorno');
  const { verifier, challenge } = pkce();
  const state = randomBytes(16).toString('hex');
  login = { provider: nome, verifier, state, redirectUri, ts: Date.now() };
  erroreLogin = null;
  const p = creaProvider(nome, { ...cliente, http: (...a) => dipendenze.http(...a) });
  return { url: p.urlAutorizzazione({ redirectUri, challenge, state }), state };
}

// Dal browser (redirect) il `state` è obbligatorio e deve coincidere. `senzaState` è solo del codice incollato
// dall'utente (route autenticata) e vale solo per un login avviato senza indirizzo di ritorno.
export async function completaLogin({ codice, state, senzaState = false }) {
  if (!login || Date.now() - login.ts > 10 * 60_000) throw new Error('Nessun collegamento in corso, riparti dal pulsante Collega');
  if (senzaState ? login.redirectUri : (!state || state !== login.state)) throw new Error('Risposta del provider non valida (state)');
  if (!codice) throw new Error('Codice mancante');
  try {
    return await concludiLogin(codice);
  } catch (err) {
    erroreLogin = err.message; // solo dopo i controlli: una richiesta estranea non interrompe l'attesa
    throw err;
  }
}

// Il provider è tornato con un errore (consenso negato). Vale solo con lo `state` del login in corso.
export function rifiutaLogin({ state }) {
  if (!login || !state || state !== login.state) return;
  login = null;
  erroreLogin = 'Collegamento annullato: l\'autorizzazione non è stata concessa';
}

async function concludiLogin(codice) {
  const { provider: nome, verifier, redirectUri } = login;
  const p = creaProvider(nome, { ...dipendenze.clienti(nome), http: (...a) => dipendenze.http(...a) });
  const t = await p.scambia({ codice, verifier, redirectUri });
  if (!t.refreshToken) throw new Error('Il provider non ha rilasciato un refresh token');
  login = null;
  // Ricollegare lo stesso provider (token revocato) mantiene l'archivio e le modifiche in coda.
  const prec = await caricaStato();
  const stesso = prec?.provider === nome && prec.archivio;
  // Solo con lo stesso account: archivio, coda e registro di numerazione appartengono a quello. Il controllo precede
  // ogni scrittura. Senza un account già noto (stato salvato da una versione precedente) non c'è nulla da confrontare.
  let account = null;
  try {
    account = await leggiAccount(nome, t);
  } catch (err) {
    if (stesso && prec.account) throw new Error(`Impossibile verificare l'account: riprova (${err.message})`);
  }
  // Account non restituito dal provider: non si può dire che sia diverso, si chiede di riprovare.
  if (stesso && prec.account && !account) throw new Error('Impossibile verificare l\'account: riprova');
  if (stesso && prec.account && account !== prec.account) {
    throw new Error('Hai effettuato l\'accesso con un account diverso da quello dell\'archivio: accedi con lo stesso account, oppure in Impostazioni scollega l\'archivio cloud e collegalo di nuovo');
  }
  // Un rinnovo vecchio ancora in volo finisce prima: non deve riscrivere il token dopo quello nuovo.
  await attendiRinnovo();
  await salvaSegreto(nome, 'refreshToken', t.refreshToken);
  stato = { provider: nome, account, connesso: true, errore: null, archivio: Boolean(stesso), copia: Boolean(prec?.copia || stesso),
    revs: stesso ? prec.revs : {}, sporchi: stesso ? prec.sporchi : [], conflitti: stesso ? prec.conflitti : [], ultimaSync: stesso ? prec.ultimaSync : null };
  accesso = { token: t.accessToken, scadenzaMs: t.scadenzaMs };
  rinnovoInCorso = null;
  remotoCache = null;
  await salvaStato();
  if (stato.archivio) await avviaSincronizzazione();
  return statoCloud();
}

async function leggiAccount(nome, t) {
  if (t.account) return t.account;
  const p = creaProvider(nome, { ...dipendenze.clienti(nome), http: (...a) => dipendenze.http(...a), token: async () => t.accessToken });
  return (await p.identita()) ?? null;
}

// ---- stato e scelta dell'archivio ----
async function classificaRemoto() {
  const elenco = await (await provider()).elenca();
  if (!elenco.length) return { tipo: 'vuoto', elenco };
  return { tipo: elenco.some((f) => f.percorso === 'config.json') ? 'archivio' : 'estraneo', elenco };
}

// Login a codice incollato (Dropbox) ancora valido: la UI lo riprende anche dopo un ricaricamento della pagina.
function loginCodiceInAttesa() {
  return login && !login.redirectUri && Date.now() - login.ts <= 10 * 60_000 ? login.provider : null;
}

export async function statoCloud() {
  await caricaStato();
  const codiceInAttesa = loginCodiceInAttesa();
  if (!stato?.provider) return { collegato: false, disponibili: disponibili(), codiceInAttesa, erroreLogin };
  const risposta = {
    erroreLogin,
    collegato: true, disponibili: disponibili(), provider: stato.provider, connesso: stato.connesso !== false, codiceInAttesa,
    archivio: Boolean(stato.archivio), ultimaSync: stato.ultimaSync ?? null, errore: stato.errore ?? null,
    inAttesa: stato.sporchi?.length ?? 0, conflitti: stato.conflitti ?? [],
  };
  if (!stato.archivio && risposta.connesso) {
    try { risposta.remoto = (await classificaRemoto()).tipo; } catch (err) { risposta.errore = err.message; }
  }
  return risposta;
}

async function elencaLocali(dir, prefisso = '') {
  const risultato = [];
  for (const voce of await readdir(dir).catch((e) => (e.code === 'ENOENT' ? [] : Promise.reject(e)))) {
    const p = path.join(dir, voce);
    if ((await stat(p)).isDirectory()) risultato.push(...await elencaLocali(p, `${prefisso}${voce}/`));
    else risultato.push(`${prefisso}${voce}`);
  }
  return risultato;
}

async function scriviLocale(base, percorso, dati) {
  const file = path.join(base, ...percorso.split('/'));
  await mkdir(path.dirname(file), { recursive: true });
  await writeFile(file, dati);
}

// La copia nuova si costruisce in una cartella a fianco e prende il posto della vecchia solo a lavoro riuscito:
// un errore a metà non tocca mai i dati in uso. La vecchia si mette da parte, mai si cancella.
async function nuovaCopiaInCostruzione() {
  const staging = `${cartellaCopia()}-nuova`;
  if ((await readdir(staging).catch(() => [])).length) await rename(staging, `${staging}-scartata-${Date.now()}`);
  await mkdir(staging, { recursive: true });
  return staging;
}
async function sostituisciCopia(staging) {
  const copia = cartellaCopia();
  if ((await readdir(copia).catch(() => [])).length) await rename(copia, `${copia}-prec-${Date.now()}`);
  await rename(staging, copia);
}

// `dati.percorso` del config è un percorso locale di questo computer: sul provider e agli altri dispositivi non serve.
function senzaPercorsoLocale(percorso, dati) {
  if (percorso !== 'config.json') return dati;
  try {
    const config = JSON.parse(dati.toString('utf-8'));
    if (!config?.dati || !('percorso' in config.dati)) return dati;
    delete config.dati.percorso;
    return Buffer.from(JSON.stringify(config, null, 2));
  } catch {
    return dati;
  }
}

// 'apri': l'archivio trovato sul provider diventa la copia locale; i dati locali attuali restano dove sono, intatti.
// 'carica': il provider è vuoto, vi si copiano i dati locali attuali (copia, non spostamento).
export async function scegliArchivio(azione) {
  controllaNonBloccato();
  await caricaStato();
  if (!stato?.connesso) throw new Error('Provider non collegato');
  if (azione !== 'apri' && azione !== 'carica') throw new Error('Azione non valida');
  const p = await provider();
  const { tipo, elenco } = await classificaRemoto();
  const origine = DATA_DIR; // letta prima di spostare qualunque cosa: dopo uno scollegamento è la copia stessa
  const revs = {};
  let staging;
  if (azione === 'apri') {
    if (tipo !== 'archivio') throw new Error(tipo === 'vuoto' ? 'Sul provider non c\'è nessun archivio da aprire' : 'La cartella sul provider contiene file estranei a un archivio');
    staging = await nuovaCopiaInCostruzione();
    for (const { percorso, rev } of elenco) {
      const letto = await p.leggi(percorso);
      if (!letto) continue;
      await scriviLocale(staging, percorso, letto.dati);
      revs[percorso] = letto.rev;
    }
  } else {
    if (tipo !== 'vuoto') throw new Error('Sul provider c\'è già qualcosa: aprilo invece di caricare');
    const tutti = await elencaLocali(origine);
    staging = await nuovaCopiaInCostruzione();
    // Dispositivo nuovo, mai configurato: config.json non c'è ancora, si parte da un archivio vuoto (getConfig applica i predefiniti).
    if (!tutti.includes('config.json')) { await scriviLocale(staging, 'config.json', Buffer.from('{}')); revs['config.json'] = await p.scrivi('config.json', Buffer.from('{}'), { rev: null }); }
    // Tutta la cartella si copia (ricevute SDI comprese, la cartella dati cambia); sul provider vanno solo i JSON.
    for (const percorso of tutti) {
      const dati = senzaPercorsoLocale(percorso, await readFile(path.join(origine, ...percorso.split('/'))));
      await scriviLocale(staging, percorso, dati);
      if (percorso.endsWith('.json')) revs[percorso] = await p.scrivi(percorso, dati, { rev: null });
    }
    // Verifica prima di cambiare archivio: il provider deve elencare tutti i file caricati.
    const caricati = new Set((await p.elenca()).map((f) => f.percorso));
    const mancanti = Object.keys(revs).filter((l) => !caricati.has(l));
    if (mancanti.length) throw new Error(`Caricamento incompleto, mancano: ${mancanti.join(', ')}`);
  }
  await sostituisciCopia(staging);
  // Prima i dati puntano alla copia, poi l'archivio risulta attivo: se il passaggio fallisce non resta salvato a metà.
  if (path.resolve(DATA_DIR) !== path.resolve(cartellaCopia())) await dipendenze.puntaDati(cartellaCopia()); // dopo uno scollegamento i dati sono già la copia
  Object.assign(stato, { revs, sporchi: [], conflitti: [], archivio: true, copia: true, errore: null, ultimaSync: new Date().toISOString() });
  await salvaStato();
  await avviaSincronizzazione();
  return statoCloud();
}

// ---- sincronizzazione ----
function sporca(rel) {
  if (!stato?.archivio || rel === FILE_NUMERAZIONE) return;
  if (!stato.sporchi.includes(rel)) stato.sporchi.push(rel);
  salvaStato();
  clearTimeout(attesa);
  attesa = setTimeout(() => sincronizza().catch(() => {}), ATTESA_PUSH_MS);
}

let ultimoConflitto = 0; // il numero nel nome cresce sempre: due copie nello stesso millisecondo non si sovrascrivono

async function salvaConflitto(percorso) {
  if (RIGENERABILI.test(percorso)) return;
  const dati = await readFile(path.join(cartellaCopia(), ...percorso.split('/'))).catch(() => null);
  if (!dati) return;
  ultimoConflitto = Math.max(Date.now(), ultimoConflitto + 1);
  const nome = `conflitti/${percorso.replace(/\.json$/, '')}-${ultimoConflitto}.json`;
  await scriviLocale(cartellaCopia(), nome, dati);
  stato.conflitti.push(nome);
  const prefisso = `conflitti/${percorso.replace(/\.json$/, '')}-`;
  const stessoFile = stato.conflitti.filter((c) => c.startsWith(prefisso));
  for (const vecchio of stessoFile.slice(0, Math.max(0, stessoFile.length - MAX_COPIE_CONFLITTO))) {
    stato.conflitti = stato.conflitti.filter((c) => c !== vecchio);
    await rm(path.join(cartellaCopia(), ...vecchio.split('/')), { force: true });
  }
}

async function giroSincronizzazione() {
  const p = await provider();
  const copia = cartellaCopia();
  const elenco = await p.elenca();
  // Stato salvato senza account (versione precedente): si annota dopo un elenco riuscito, quindi con un token valido
  // (un rinnovo rifiutato conta una volta sola). Un tentativo per processo: se manca il permesso non si insiste.
  if (!stato.account && !accountCercato) {
    accountCercato = true;
    stato.account = (await p.identita().catch(() => null)) ?? null;
  }
  for (const { percorso, rev } of elenco) {
    if (stato.revs[percorso] === rev) continue;
    if (stato.sporchi.includes(percorso)) {
      await salvaConflitto(percorso);
      stato.sporchi = stato.sporchi.filter((s) => s !== percorso);
    }
    const letto = await p.leggi(percorso);
    if (!letto) continue;
    await scriviLocale(copia, percorso, letto.dati);
    stato.revs[percorso] = letto.rev;
  }
  for (const percorso of [...stato.sporchi]) {
    const dati = await readFile(path.join(copia, ...percorso.split('/'))).catch(() => null);
    if (dati) {
      try {
        stato.revs[percorso] = await p.scrivi(percorso, dati, { rev: stato.revs[percorso] ?? null });
      } catch (err) {
        if (!(err instanceof ConflittoRev)) throw err;
        // Rev non più valida: se il file remoto non c'è più si ricrea al prossimo giro, altrimenti decide il pull.
        if (!await p.leggi(percorso)) delete stato.revs[percorso];
        continue;
      }
    }
    stato.sporchi = stato.sporchi.filter((s) => s !== percorso);
  }
}

// Un giro: pull poi push. I giri si mettono in coda (mai due insieme): chi chiama dopo una scrittura vede
// pubblicata anche quella. Gli errori di rete restano nello stato (lettura locale sempre possibile, scritture in coda).
export function sincronizza() {
  const giro = async () => {
    await caricaStato();
    if (!stato?.archivio || stato.connesso === false) return statoCloud();
    try {
      await giroSincronizzazione();
      stato.errore = null; stato.ultimaSync = new Date().toISOString();
    } catch (err) {
      stato.errore = err instanceof NonAutorizzato ? 'Accesso al provider scaduto o revocato: ricollega' : `Sincronizzazione non riuscita: ${err.message}`;
      if (err instanceof NonAutorizzato) stato.connesso = false;
      logger.warn('Sincronizzazione cloud', { errore: err.message });
    }
    await salvaStato();
    return statoCloud();
  };
  const risultato = codaSync.then(giro);
  codaSync = risultato.catch(() => {});
  return risultato;
}

// Un archivio cloud collegato ma non sincronizzabile blocca l'emissione: il registro non si può aggiornare con
// la precondizione e due dispositivi potrebbero scegliere lo stesso numero.
export async function sincronizzaPrimaDiEmettere() {
  await caricaStato();
  if (!stato?.archivio) return;
  const s = await sincronizza();
  if (!s.connesso || s.errore) throw new Error(`Emissione bloccata: archivio cloud non sincronizzato (${s.errore ?? 'non connesso'})`);
}

// Accesso diretto al provider per il registro di numerazione (scrittura condizionale). null senza archivio cloud.
export async function remotoPerNumerazione() {
  await caricaStato();
  if (!stato?.archivio) return null;
  if (stato.connesso === false) throw new Error('Archivio cloud disconnesso: ricollega il provider per emettere');
  const p = await provider();
  return {
    leggi: (percorso) => p.leggi(percorso),
    scrivi: (percorso, dati, opzioni) => p.scrivi(percorso, dati, opzioni),
    // Dopo la scrittura sul provider la copia locale si allinea e il file non risulta da caricare.
    async registraLocale(percorso, dati, rev) {
      await scriviLocale(DATA_DIR, percorso, dati);
      stato.revs[percorso] = rev;
      await salvaStato();
    },
  };
}

export async function disconnetti() {
  await caricaStato();
  if (!stato?.provider) return statoCloud();
  // Prima si ferma tutto e si lascia finire un giro in corso: non deve trovare lo stato cambiato sotto i piedi.
  clearInterval(timer); clearTimeout(attesa);
  setDopoScrittura(null);
  await codaSync;
  await attendiRinnovo(); // altrimenti un token ruotato verrebbe salvato dopo la cancellazione
  const nome = stato.provider;
  await dipendenze.segreti.deletePassword(KEYTAR_SERVICE, account(nome, 'refreshToken'));
  // Nessuna cancellazione di dati: la copia locale resta la cartella dati (`copia`), ma non si sincronizza più.
  stato = { copia: true };
  await salvaStato();
  await _azzera();
  return statoCloud();
}

export async function avviaSincronizzazione() {
  await caricaStato();
  if (!stato?.archivio) return;
  setDopoScrittura(sporca);
  clearInterval(timer);
  timer = setInterval(() => sincronizza().catch(() => {}), INTERVALLO_MS);
  sincronizza().catch(() => {});
}

let ritentato = false; // un solo nuovo tentativo per processo

// Da chiamare all'avvio, dopo applicaPercorsoDatiAllAvvio: rimette DATA_DIR sulla copia e riprende i giri.
// Restituisce la cartella della copia (gli ambienti embedded la usano per backup e stato), null senza archivio cloud.
export async function riprendiCloud() {
  await caricaStato();
  if (!stato?.archivio && !stato?.copia) return null;
  setDataDir(cartellaCopia());
  // Una disconnessione salvata può venire da un guasto temporaneo: all'avvio si riprova col refresh token.
  // Se è davvero revocato, il primo giro rimette `connesso: false`.
  if (stato.archivio && stato.connesso === false && !ritentato) {
    stato.connesso = true;
    stato.errore = null;
    await salvaStato();
  }
  ritentato = true;
  if (stato.archivio) await avviaSincronizzazione();
  return cartellaCopia();
}

// Dopo il ripristino di un backup i file sono scritti senza passare da jsonStore: con un archivio cloud attivo
// tutti i JSON risultano da caricare, altrimenti il provider resterebbe con i dati vecchi.
export async function segnaTuttoDaCaricare() {
  await caricaStato();
  if (!stato?.archivio) return;
  const tutti = (await elencaLocali(DATA_DIR)).filter((p) => p.endsWith('.json') && p !== FILE_NUMERAZIONE && !p.startsWith('conflitti/'));
  stato.sporchi = [...new Set([...stato.sporchi, ...tutti])];
  await salvaStato();
  sincronizza().catch(() => {});
}

// Scollegato e con i dati spostati altrove (cartella di un client, altra cartella): all'avvio non si torna alla copia.
impostaDopoCambioPercorso(async (nuovo) => {
  await caricaStato();
  if (stato && !stato.archivio && stato.copia && path.resolve(nuovo) !== path.resolve(cartellaCopia())) {
    stato.copia = false;
    await salvaStato();
  }
});

impostaCloud({ remotoPerNumerazione, sincronizzaPrimaDiEmettere, segnaTuttoDaCaricare });

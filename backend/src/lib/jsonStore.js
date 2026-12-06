// Archiviazione dati su file JSON semplice (flat file), portabile e senza dipendenze da DB.
// Ogni "collezione" è una cartella; ogni record è un file <chiave>.json al suo interno.
import { readFile, writeFile, mkdir, readdir, rm } from 'node:fs/promises';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import path from 'node:path';

const execFileAsync = promisify(execFile);

const DATA_DIR_DEFAULT = path.join(import.meta.dirname, '..', '..', 'data');

// Mutabile: cambiata da configService dopo lo spostamento fisico dei file (percorso dati
// configurabile da Impostazioni). Il binding `export let` è live per chi importa DATA_DIR,
// niente riavvio del processo necessario.
export let DATA_DIR = DATA_DIR_DEFAULT;

// Usata da configService per applicare l'override letto da config.json all'avvio, prima
// di qualunque altra lettura/scrittura su disco.
export function setDataDir(dir) {
  DATA_DIR = dir || DATA_DIR_DEFAULT;
}

// Notifica dopo ogni scrittura (percorso relativo): la sincronizzazione con i provider cloud
// sa così quali file caricare. Un solo ascoltatore; un suo errore non fa fallire la scrittura.
let dopoScrittura = null;
export function setDopoScrittura(fn) {
  dopoScrittura = fn;
}

// Difesa in profondità: nessuna chiave, da qualunque chiamante, può risolvere fuori dalla cartella dati.
function percorsoInArchivio(relativePath) {
  const file = path.join(DATA_DIR, relativePath);
  const risolto = path.resolve(file);
  if (risolto !== path.resolve(DATA_DIR) && !risolto.startsWith(path.resolve(DATA_DIR) + path.sep)) throw Object.assign(new Error('Percorso fuori dall\'archivio dati'), { status: 400, expose: true, client: true });
  return file;
}

async function ensureDir(dir) {
  await mkdir(dir, { recursive: true });
}

// Un processo avviato da launchd (servizio in background) ha di default la materializzazione dei file "dataless"
// (Dropbox/OneDrive online-only) disattivata: ogni lettura fallisce subito con errno -11 (EDEADLK) e non
// riesce mai, perché nessuno scarica il file. Un helper osascript attiva la policy I/O
// IOPOL_MATERIALIZE_DATALESS_FILES_ON nel proprio processo e legge il file, così il provider lo scarica.
// osascript è sempre presente su macOS (a differenza di python3).
const scriptIdrata = (file) => "ObjC.import('Foundation');"
  + "ObjC.bindFunction('setiopolicy_np',['int',['int','int','int']]);"
  + '$.setiopolicy_np(3,0,2);'
  + `var d=$.NSData.dataWithContentsOfFile(${JSON.stringify(file)});`
  + "if(d.isNil()) throw new Error('lettura non riuscita');"
  + 'd.length;';

// Letture concorrenti dello stesso file condividono un solo helper; al massimo MAX_IDRATAZIONI helper insieme
// (una cartella fredda con decine di file non lancia decine di osascript).
const MAX_IDRATAZIONI = 4;
// shortcut: una lettura può restare ferma fino a ATTESA_SLOT_MS + 20 s di helper + ~7 s di tentativi (≈ 42 s) con cartella
// fredda molto grande; passare a un'idratazione unica della cartella se serve meno.
const ATTESA_SLOT_MS = 15_000; // oltre, si rinuncia all'idratazione: la lettura prosegue coi suoi tentativi e poi fallisce
const inCorso = new Map();
let attive = 0;
const inAttesa = [];

// Il turno passa direttamente al primo in coda (nessun contatore da incrementare di nuovo): niente sorpassi.
async function conSlot(fn) {
  if (attive >= MAX_IDRATAZIONI) {
    let ok; let timer;
    const turno = new Promise((r) => { ok = r; });
    inAttesa.push(ok);
    const arrivato = await Promise.race([turno.then(() => true), new Promise((r) => { timer = setTimeout(() => r(false), ATTESA_SLOT_MS); })]);
    clearTimeout(timer);
    if (!arrivato) { const i = inAttesa.indexOf(ok); if (i >= 0) { inAttesa.splice(i, 1); throw new Error('nessuno slot di idratazione libero'); } }
  } else attive++;
  try { return await fn(); } finally { const prossimo = inAttesa.shift(); if (prossimo) prossimo(); else attive--; }
}

export function idrataFile(file, esegui = execFileAsync) {
  if (process.platform !== 'darwin') return Promise.resolve(false);
  if (inCorso.has(file)) return inCorso.get(file);
  const p = conSlot(() => esegui('/usr/bin/osascript', ['-l', 'JavaScript', '-e', scriptIdrata(file)], { timeout: 20_000 }))
    .then(() => true, () => false)
    .finally(() => inCorso.delete(file));
  inCorso.set(file, p);
  return p;
}

// File non ancora scaricato dal provider cloud (Dropbox/OneDrive "dataless"): la lettura fallisce con errno -11
// (EDEADLK). Al primo errore si fa scaricare il file da un helper con la materializzazione attiva (idrataFile),
// poi si riprova: il provider può metterci qualche secondo.
export async function leggiConRiprova(file, tentativi = 6, attesaMs = 500, leggi = readFile, idrata = idrataFile) {
  let idratato = false;
  for (let i = 1; ; i++) {
    try {
      return await leggi(file);
    } catch (err) {
      if (err.errno !== -11 || i >= tentativi) throw err;
      if (!idratato) { idratato = true; await idrata(file); continue; }
      await new Promise((r) => setTimeout(r, attesaMs * i));
    }
  }
}

// Legge un file JSON; restituisce defaultValue se non esiste ancora.
export async function readJson(relativePath, defaultValue = null) {
  const file = percorsoInArchivio(relativePath);
  try {
    const raw = (await leggiConRiprova(file)).toString('utf-8');
    return JSON.parse(raw);
  } catch (err) {
    if (err.code === 'ENOENT') return defaultValue;
    throw err;
  }
}

// Scrive un oggetto come JSON leggibile (indentato) su file, creando le cartelle necessarie.
export async function writeJson(relativePath, data) {
  const file = percorsoInArchivio(relativePath);
  await ensureDir(path.dirname(file));
  await writeFile(file, JSON.stringify(data, null, 2), 'utf-8');
  try { dopoScrittura?.(relativePath); } catch { /* la scrittura locale è riuscita */ }
}

// Elimina un file JSON dall'archivio; nessun errore se non esiste.
export async function eliminaJson(relativePath) {
  await rm(percorsoInArchivio(relativePath), { force: true });
  try { dopoScrittura?.(relativePath); } catch { /* l'eliminazione locale è riuscita */ }
}

// Elenca i nomi (senza estensione) dei file .json presenti in una cartella dell'archivio.
export async function listNomi(relativeDir) {
  const dir = percorsoInArchivio(relativeDir);
  try {
    const files = await readdir(dir);
    return files.filter(f => f.endsWith('.json')).map(f => f.replace(/\.json$/, ''));
  } catch (err) {
    if (err.code === 'ENOENT') return [];
    throw err;
  }
}

// Elenca le chiavi (nomi file senza estensione) di una sottocartella. Con `formato` (RegExp)
// restano solo i nomi che lo rispettano: copie in conflitto dei provider cloud e file estranei
// ("x (conflicted copy).json") non diventano record; vedi listEstranei per segnalarli.
export async function listKeys(relativeDir, formato) {
  const nomi = await listNomi(relativeDir);
  return formato ? nomi.filter(n => formato.test(n)) : nomi;
}

// Nomi che NON rispettano il formato: l'altra metà di listKeys(dir, formato).
export async function listEstranei(relativeDir, formato) {
  return (await listNomi(relativeDir)).filter(n => !formato.test(n));
}

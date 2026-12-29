// Imposta di bollo trimestrale sulle fatture elettroniche.
// FP-025.
//
// Calcola il bollo accumulato per trimestre nell'anno, applica i rinvii previsti dalla guida
// AdE (importo Q1 sotto 5.000 € → versa con Q2; importo Q1+Q2 sotto 5.000 € → versa con Q3),
// e produce scadenze compatibili con generaF24Pdf (righe[] con sezione 'erario').
// Ogni trimestre tiene il suo codice tributo (2521-2524), anche se versato dopo (ris. AdE 42/E del 2019).
// I pagamenti segnati a mano stanno in bolloPagato.json, per trimestre di origine: non in f24Versamenti.json,
// dove finirebbero nel totale «Versato» delle imposte.
//
// Data di riferimento: data della FATTURA (anno + mese dal percorso file). La guida AdE
// indica la data di "consegna SDI", ma nella prima versione si usa la data fattura come stima.
import { readJson, writeJson } from '../lib/jsonStore.js';
import { tutteLeFattureRisolte } from './forfettarioService.js';
import { regoleAnno } from './regoleFiscaliService.js';
import { primoGiornoLavorativo } from './scadenzeFiscaliService.js';

// Restituisce il trimestre (1-4) per un mese (1-12).
function trimestre(mese) {
  return Math.ceil(mese / 3);
}

// Somma il bollo per trimestre dell'anno dato, a partire dalle fatture già risolte.
// Funzione pura (fatture in input, niente I/O).
export function bolloPerTrimestre(anno, fatture) {
  const totali = [0, 0, 0, 0]; // indice 0 = Q1, ..., 3 = Q4
  for (const f of fatture) {
    if (f.anno !== anno) continue;
    if (!f.bolloApplicabile || !f.bollo) continue;
    totali[trimestre(f.mese) - 1] = Number((totali[trimestre(f.mese) - 1] + f.bollo).toFixed(2));
  }
  return totali; // [Q1, Q2, Q3, Q4]
}

// Trimestre di scadenza (1-4) in cui si versa ciascun trimestre di origine.
export function trimestriDiVersamento(totali, sogliaRinvio) {
  const [q1, q2] = totali;
  // «Inferiore a 5.000 euro» (D.Lgs. 123/2025, art. 152, c. 2): a 5.000 esatti non si rinvia.
  const insieme = Number((q1 + q2).toFixed(2)) < sogliaRinvio;
  return [q1 >= sogliaRinvio ? 1 : insieme ? 3 : 2, insieme ? 3 : 2, 3, 4];
}

// Importi da versare a ciascuna delle 4 scadenze (0 = niente a quella scadenza).
export function applicaRinviBollo(totali, sogliaRinvio) {
  const finali = [0, 0, 0, 0];
  trimestriDiVersamento(totali, sogliaRinvio).forEach((s, i) => { finali[s - 1] = Number((finali[s - 1] + totali[i]).toFixed(2)); });
  return finali;
}

const NOMI_TRIM = ['', 'I', 'II', 'III', 'IV'];
const CHIAVI = ['primoTrimestre', 'secondoTrimestre', 'terzoTrimestre', 'quartoTrimestre'];
const FILE_PAGATI = 'bolloPagato.json';
const centesimi = (n) => Math.round(n * 100) / 100;
const errore = (messaggio) => Object.assign(new Error(messaggio), { status: 400 });

export function dataScadenzaBollo(sc, anno) {
  const annoScadenza = sc.annoSuccessivo ? anno + 1 : anno;
  // «28 febbraio» è la fine del mese: negli anni bisestili si versa entro il 29 (guida AdE bollo FE).
  const giorno = sc.mese === 2 && sc.giorno >= 28 ? new Date(annoScadenza, 2, 0).getDate() : sc.giorno;
  return primoGiornoLavorativo(annoScadenza, sc.mese, giorno);
}

const leggiPagati = async () => {
  const pagati = await readJson(FILE_PAGATI, []);
  return Array.isArray(pagati) ? pagati : [];
};

// Le scritture passano una alla volta: due clic ravvicinati non si sovrascrivono.
let coda = Promise.resolve();
function aggiornaPagati(fn) {
  const fatto = coda.then(async () => writeJson(FILE_PAGATI, fn(await leggiPagati())));
  coda = fatto.catch(() => {});
  return fatto;
}

// `scadenze` contiene solo quello che resta da versare (notifiche, app e F24 leggono queste);
// `trimestri` ha tutti i trimestri con un importo o un pagamento segnato.
export async function scadenzeBollo(anno) {
  const regole = await regoleAnno(anno);
  const totali = bolloPerTrimestre(anno, await tutteLeFattureRisolte());
  const sogliaRinvio = regole.bollo?.sogliaRinvio ?? 5000;
  const scad = regole.bollo?.scadenze ?? {};
  const codici = regole.bollo?.codiciTributo ?? {};
  const pagati = await leggiPagati();
  const versamento = trimestriDiVersamento(totali, sogliaRinvio);

  const trimestri = [];
  for (let t = 1; t <= 4; t++) {
    const importo = totali[t - 1];
    const registrato = pagati.find((p) => p.anno === anno && p.trimestre === t);
    const sc = scad[CHIAVI[versamento[t - 1] - 1]];
    if (!sc || (!(importo > 0) && !registrato)) continue;
    const pagato = registrato?.importo ?? 0;
    trimestri.push({
      anno,
      trimestre: t,
      scadenzaTrimestre: versamento[t - 1],
      data: dataScadenzaBollo(sc, anno),
      codice: codici[CHIAVI[t - 1]],
      importo,
      pagato,
      pagatoIl: registrato?.data ?? null,
      residuo: Math.max(0, centesimi(importo - pagato)),
    });
  }

  const scadenze = [];
  for (let s = 1; s <= 4; s++) {
    const righe = trimestri.filter((q) => q.scadenzaTrimestre === s && q.residuo > 0).map((q) => ({
      sezione: 'erario',
      codice: q.codice,
      annoRiferimento: anno,
      importo: q.residuo,
      descrizione: `Bollo fatture ${NOMI_TRIM[q.trimestre]} trim. ${anno}${q.scadenzaTrimestre === q.trimestre ? '' : ' (rinvio)'}`,
    }));
    if (!righe.length) continue;
    const totale = centesimi(righe.reduce((tot, r) => tot + r.importo, 0));
    scadenze.push({
      trimestre: s,
      data: trimestri.find((q) => q.scadenzaTrimestre === s).data,
      importo: totale,
      totaliBase: totali2obj(totali),
      righe,
      totale,
      totaleConMaggiorazione: totale,
    });
  }

  return {
    anno,
    totaliBase: totali2obj(totali),
    sogliaRinvio,
    scadenze,
    trimestri,
    nota: 'Importi stimati: data di riferimento = data fattura (non data consegna SDI).',
  };
}

// Per la pagina: fino alla sua scadenza, il IV trimestre dell'anno prima resta visibile anche nell'anno in corso.
export async function bolloConArretrato(anno) {
  const bollo = await scadenzeBollo(anno);
  const oggi = new Date().toLocaleDateString('en-CA', { timeZone: 'Europe/Rome' });
  if (anno !== Number(oggi.slice(0, 4))) return bollo;
  const precedente = await scadenzeBollo(anno - 1);
  return { ...bollo, arretrati: precedente.trimestri.filter((q) => q.trimestre === 4 && oggi <= q.data) };
}

function controlla(anno, trim) {
  if (!Number.isInteger(anno) || anno < 2000 || anno > 2100) throw errore('Anno non valido');
  if (![1, 2, 3, 4].includes(trim)) throw errore('Trimestre non valido');
}

// `importo` è il totale del trimestre visto da chi conferma: se nel frattempo è cambiato verso l'alto resta la
// differenza da versare, se è sceso si chiede di ricaricare.
export async function segnaBolloPagato(anno, trim, importo) {
  controlla(anno, trim);
  const attuale = bolloPerTrimestre(anno, await tutteLeFattureRisolte())[trim - 1];
  if (!(typeof importo === 'number' && importo > 0 && importo <= attuale + 0.005)) throw errore('L\'importo del trimestre è cambiato: ricarica la pagina.');
  const data = new Date().toLocaleDateString('en-CA', { timeZone: 'Europe/Rome' });
  await aggiornaPagati((pagati) => [...pagati.filter((p) => !(p.anno === anno && p.trimestre === trim)), { anno, trimestre: trim, importo: centesimi(importo), data }]);
}

export async function annullaBolloPagato(anno, trim) {
  controlla(anno, trim);
  await aggiornaPagati((pagati) => pagati.filter((p) => !(p.anno === anno && p.trimestre === trim)));
}

function totali2obj(arr) {
  return { Q1: arr[0], Q2: arr[1], Q3: arr[2], Q4: arr[3] };
}

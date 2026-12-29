// Versamenti F24 inseriti manualmente (imposta sostitutiva, INPS): input minimo per
// confrontare stimato (forfettarioService) vs effettivamente versato, senza scraping/OCR
//.
import { readJson, writeJson } from '../lib/jsonStore.js';
import { randomUUID } from 'node:crypto';

const FILE = 'f24Versamenti.json';

// Anno del pagamento dal testo AAAA-MM-GG: `new Date` lo legge in UTC e a ovest di Greenwich cambia il 1° gennaio.
const annoPagamento = (v) => Number(String(v.data).slice(0, 4));

export async function listVersamenti(anno) {
  const versamenti = await readJson(FILE, []);
  return anno ? versamenti.filter((v) => annoPagamento(v) === anno) : versamenti;
}

// 1715 plusvalenze cripto; 1727/1728/1729 IVCA saldo/acconti (Ris. AdE 36/E 2023 e 10/E 2024).
const CODICI_VALIDI = ['1790', '1791', '1792', '1715', '1727', '1728', '1729', 'PXX', 'P10', ''];

// Causali dei contributi INPS che possono essere acconti; DPPI (interessi e maggiorazione) resta fuori.
const CAUSALI_ACCONTO_INPS = ['PXX', 'P10', 'PXXR', 'P10R', ''];

// `annoRiferimento` (facoltativo) = anno a cui si riferiscono i contributi: stessa chiave scritta da f24StateService.
export async function aggiungiVersamento({ data, tipo, importo, codice = '', annoRiferimento }) {
  if (!data || !tipo || !(importo > 0)) throw new Error('Dati versamento non validi');
  if (!CODICI_VALIDI.includes(codice)) throw new Error(`Codice tributo non valido: ${codice}`);
  const anno = annoRiferimento ? Number(annoRiferimento) : null;
  if (anno !== null && !(Number.isInteger(anno) && anno >= 2000 && anno <= 2100)) throw new Error(`Anno di riferimento non valido: ${annoRiferimento}`);
  const versamenti = await readJson(FILE, []);
  const versamento = { id: randomUUID(), data, tipo, importo: Number(importo), ...(codice ? { codice } : {}), ...(anno ? { annoRiferimento: anno } : {}) };
  versamenti.push(versamento);
  await writeJson(FILE, versamenti);
  return versamento;
}

// Somma dei contributi INPS versati nell'anno (tipo 'INPS'): quota deducibile (L. 190/2014 c. 64).
export function contributiInpsVersati(versamenti, anno) {
  return Number(
    versamenti
      .filter((v) => v.tipo === 'INPS' && annoPagamento(v) === anno)
      .reduce((tot, v) => tot + v.importo, 0)
      .toFixed(2)
  );
}

// Acconti d'imposta versati PER l'anno N (codici 1790/1791 pagati con anno di riferimento N).
// Restituisce null se nessun versamento ha il codice: il chiamante usa la stima come ripiego.
export function accontiImpostaVersati(versamenti, anno) {
  const conCodice = versamenti.filter(
    (v) => (v.codice === '1790' || v.codice === '1791') && annoPagamento(v) === anno
  );
  if (!conCodice.length) return null;
  // A5: la maggiorazione del differimento non conta come acconto versato (Istr. Redditi PF 2026 fasc. 3, rigo LM45).
  return Number(conCodice.reduce((tot, v) => tot + v.importo - (v.maggiorazione ?? 0), 0).toFixed(2));
}

// Acconti INPS versati PER l'anno `anno`: pagati in quell'anno e con anno di riferimento esplicito uguale.
// Acconto e saldo hanno la stessa causale: il saldo dell'anno prima ha un altro anno di riferimento, il saldo
// di `anno` si paga l'anno dopo. I versamenti senza anno di riferimento non si usano: a giugno sarebbero ambigui.
// null se nessuno è registrato: il chiamante usa la stima come ripiego.
export function accontiInpsVersati(versamenti, anno) {
  const acconti = versamenti.filter((v) => v.tipo === 'INPS' && v.annoRiferimento === anno
    && CAUSALI_ACCONTO_INPS.includes(v.codice ?? '') && annoPagamento(v) === anno);
  if (!acconti.length) return null;
  return Number(acconti.reduce((tot, v) => tot + v.importo, 0).toFixed(2));
}

// Acconti INPS dell'anno `anno`, unico calcolo per piano F24 e prospetto della dichiarazione: quelli registrati,
// altrimenti la stima = 80% dell'INPS sul reddito dell'anno prima. `inpsAnnoPrecedente` va calcolato con le regole di
// `anno`: l'acconto per N usa il reddito di N-1 con l'aliquota di N (Circ. INPS 8/2026 §4.2).
export function accontiInpsAnno(versamenti, anno, inpsAnnoPrecedente) {
  const versati = accontiInpsVersati(versamenti, anno);
  const importo = versati ?? Number((inpsAnnoPrecedente * 0.8).toFixed(2));
  const testo = `${importo.toLocaleString('it-IT', { minimumFractionDigits: 2, maximumFractionDigits: 2 })} €`;
  return {
    importo,
    registrati: versati !== null,
    avviso: versati !== null
      ? `Acconti INPS ${anno} registrati: ${testo}, somma dei versamenti con anno di riferimento ${anno}. Se manca un acconto, il saldo risulta troppo alto.`
      : `Acconti INPS ${anno} stimati dall'anno precedente: ${testo}. Nessun versamento INPS registrato con anno di riferimento ${anno}.`,
  };
}

// Acconti IVCA (1728/1729) versati nell'anno `anno`, per l'anno stesso. null se nessuno è registrato.
export function accontiIvcaVersati(versamenti, anno) {
  const conCodice = versamenti.filter(
    (v) => (v.codice === '1728' || v.codice === '1729') && annoPagamento(v) === anno
  );
  if (!conCodice.length) return null;
  return Number(conCodice.reduce((tot, v) => tot + v.importo - (v.maggiorazione ?? 0), 0).toFixed(2));
}

export async function eliminaVersamento(id) {
  const versamenti = await readJson(FILE, []);
  const rimasti = versamenti.filter((v) => v.id !== id);
  await writeJson(FILE, rimasti);
}

// Riga tabella "Versamenti > Modello F24" del Cassetto Fiscale (agenziaentrate.gov.it), dopo
// copia-incolla (cmd+A/cmd+C) dell'intera pagina: "31/12/2025  1  645,83 €  -  -". Non riporta
// il codice tributo (serve "Ricerche tributi F24" per quello), solo data e saldo aggregato del
// versamento — importato come tipo generico "F24 (import Cassetto Fiscale)", l'utente corregge
// il tipo a mano se serve distinguere imposta/INPS. Regex, non un LLM: i dati sono numeri esatti,
// nessuna ambiguità da risolvere semanticamente, e zero rischio di importo "interpretato" male.
const RIGA_VERSAMENTO = /^(\d{1,2}\/\d{1,2}\/\d{4})\s+\d+\s+([\d.]+,\d{2})\s*€/;

export function estraiVersamentiDaTesto(testo) {
  const risultati = [];
  for (const riga of testo.split('\n')) {
    const m = riga.trim().match(RIGA_VERSAMENTO);
    if (!m) continue;
    const [giorno, mese, anno] = m[1].split('/');
    const data = `${anno}-${mese.padStart(2, '0')}-${giorno.padStart(2, '0')}`;
    const importo = Number(m[2].replace(/\./g, '').replace(',', '.'));
    risultati.push({ data, tipo: 'F24 (import Cassetto Fiscale)', importo });
  }
  return risultati;
}

// Salva i versamenti estratti in upsert su data+importo (stesso versamento della stessa
// pagina, incollata di nuovo o con la sua "quietanza" aggiornata): il nuovo sostituisce il
// vecchio invece di duplicarlo. Data+importo, non la sola data, perché nella stessa giornata
// possono legittimamente cadere più versamenti F24 distinti (es. due rate).
export function esportaVersamentiCsv(versamenti) {
  const righe = ['Data,Tipo,Importo'];
  for (const v of versamenti) {
    righe.push(`${v.data},${v.tipo},${v.importo.toFixed(2)}`);
  }
  return righe.join('\n');
}

export async function importaVersamenti(candidati) {
  const esistenti = await readJson(FILE, []);
  let aggiornati = 0;
  const risultato = [...esistenti];
  const importati = [];
  for (const c of candidati) {
    const indiceEsistente = risultato.findIndex((v) => v.data === c.data && v.importo === c.importo);
    const versamento = { id: indiceEsistente >= 0 ? risultato[indiceEsistente].id : randomUUID(), ...c };
    if (indiceEsistente >= 0) {
      risultato[indiceEsistente] = versamento;
      aggiornati++;
    } else {
      risultato.push(versamento);
    }
    importati.push(versamento);
  }
  await writeJson(FILE, risultato);
  return { importati, aggiornati };
}

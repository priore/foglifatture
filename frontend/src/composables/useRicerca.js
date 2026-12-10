// Ricerca globale (⌘K / Ctrl+K): stato di apertura condiviso e logica pura di costruzione e filtro delle voci.
import { ref } from 'vue';
import { PASSO_BACKUP } from '../wizardImportaStoricoPassi.js';
import { indirizzoNuovaFattura } from './useMeseSelezionato.js';

// Un solo punto per riconoscere Apple: l'etichetta nel menu e la scorciatoia vera non possono divergere.
export const eMac = typeof navigator !== 'undefined' && /^(Mac|iP)/.test(navigator.platform);
export const ricercaAperta = ref(false);
export const apriRicerca = () => { ricercaAperta.value = true; };
export const chiudiRicerca = () => { ricercaAperta.value = false; };

const normalizza = (s) => String(s ?? '').normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase();

/**
 * Tutte le parole cercate devono comparire nel testo della voce (etichetta + parole chiave), senza accenti né maiuscole.
 * Ordine: numero esatto del documento, poi etichetta che inizia con il testo, poi il resto. Il taglio è per gruppo,
 * così le fatture non spingono fuori le pagine né il contrario.
 */
export function filtraVoci(voci, testo, perGruppo = 10) {
  const q = normalizza(testo).trim();
  const parole = q.split(/\s+/).filter(Boolean);
  const trovate = parole.length ? voci.filter((v) => { const t = normalizza(`${v.etichetta} ${v.chiavi ?? ''}`); return parole.every((p) => t.includes(p)); }) : voci;
  const punti = (v) => (v.numero && parole.includes(normalizza(v.numero)) ? 0 : normalizza(v.etichetta).startsWith(q) ? 1 : 2);
  const ordinate = trovate.map((v, i) => ({ v, i, p: punti(v) })).sort((a, b) => a.p - b.p || a.i - b.i).map((x) => x.v);
  const conteggio = new Map();
  const tenute = ordinate.filter((v) => { const n = (conteggio.get(v.gruppo) ?? 0) + 1; conteggio.set(v.gruppo, n); return n <= perGruppo; });
  // Stesso ordine dei gruppi di partenza, dentro ogni gruppo l'ordine di rilevanza.
  const ordineGruppi = [...new Set(voci.map((v) => v.gruppo))];
  return ordineGruppi.flatMap((g) => tenute.filter((v) => v.gruppo === g));
}

const PAGINE = [
  ['Dashboard forfettario', '/dashboard', 'home riepilogo'],
  ['Timesheet mensile', '/timesheet', 'ore giorni', 'timesheet'],
  ['Fatture', '/fattura', 'fattura emetti'],
  ['Clienti', '/clienti', 'cliente'],
  ['F24', '/versamenti-f24', 'f24 tasse versamenti scadenze crediti'],
  ['Bitcoin', '/bitcoin', 'btc cripto'],
  ['Cronologia PEC', '/pec-cronologia', 'sdi invii'],
  ['Importa dati', '/importa-storico', 'importa storico excel xml pagamenti'],
  ['Backup e ripristino', '/importa-storico', 'backup esporta ripristina', 'backup', { passo: PASSO_BACKUP }],
  ['Privacy', '/privacy', ''],
];

/**
 * Voci cercabili. Input: passi di Impostazioni, clienti attivi della config, documenti (fatture e note di credito).
 * Ogni voce porta la destinazione già pronta per il router.
 */
export function costruisciVoci({ passi = [], clienti = [], documenti = [], soloFatture = false } = {}) {
  // `clienti` comprende anche i disattivati (per il nome nelle fatture); solo gli attivi diventano voci. Senza `attivo` vale attivo.
  const nomeCliente = new Map(clienti.map((c) => [c.id, c.denominazione]));
  const voci = [];
  for (const [etichetta, path, chiavi, id, query] of PAGINE) {
    if (id === 'timesheet' && soloFatture) continue;
    voci.push({ gruppo: 'Pagine', etichetta, chiavi, a: query ? { path, query } : { path } });
  }
  voci.push({ gruppo: 'Azioni', etichetta: 'Nuova fattura', chiavi: 'crea emetti', a: indirizzoNuovaFattura() });
  // Per nome, non per indice: l'elenco dei passi dipende dal dispositivo e può cambiare dopo la costruzione delle voci.
  passi.forEach((p) => voci.push({ gruppo: 'Impostazioni', etichetta: p, chiavi: 'impostazioni configurazione', a: { path: '/impostazioni', query: { passo: p } } }));
  for (const c of clienti.filter((x) => x.attivo !== false && x.denominazione)) {
    voci.push({ gruppo: 'Clienti', etichetta: c.denominazione, chiavi: `${c.partitaIva ?? ''}`, a: { path: '/fattura', query: { cliente: c.id } } });
  }
  const ordinati = [...documenti].sort((a, b) => (b.anno - a.anno) || (b.mese - a.mese));
  for (const d of ordinati) {
    const cliente = nomeCliente.get(d.clienteId) ?? d.clienteId;
    // Un cliente cancellato non è apribile in Fatture; i disattivati con documenti sì.
    if (!nomeCliente.has(d.clienteId)) continue;
    if (!Number.isFinite(d.anno) || !Number.isFinite(d.mese) || !d.clienteId) continue;
    const mese = String(d.mese).padStart(2, '0');
    voci.push({ gruppo: 'Fatture', numero: String(d.numero), etichetta: `${d.nota ? 'Nota di credito' : 'Fattura'} ${d.numero} · ${cliente} · ${mese}/${d.anno}`, chiavi: '', a: { path: '/fattura', query: { anno: d.anno, mese: d.mese, cliente: d.clienteId } } });
  }
  return voci;
}

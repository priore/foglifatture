// Scorciatoie da tastiera e comandi dell'app: Alt+1…6 (⌥ sul Mac) per le sezioni, ⌘S / Ctrl+S per salvare.
import { capacita } from './useCapacita.js';
import { soloFatture } from './useClienteAttivo.js';
import { indirizzoNuovaFattura } from './useMeseSelezionato.js';
import { eMac, apriRicerca, ricercaAperta } from './useRicerca.js';

// Ordine delle cifre 1…6.
export const SEZIONI = ['/dashboard', '/timesheet', '/fattura', '/clienti', '/versamenti-f24', '/impostazioni'];
export const POPUP = '[aria-modal="true"], .modal-overlay, .cal-overlay, .ai-overlay, .otp-overlay';
const popupAperto = () => ricercaAperta.value || Boolean(globalThis.document?.querySelector(POPUP));

// Il router lo passa chi monta l'app: importarlo da qui creerebbe un ciclo con le viste.
let router = null;
export const collegaRouter = (r) => { router = r; };

let salva = null;
/** La pagina che sa salvare si registra al montaggio e chiama la funzione restituita allo smontaggio. */
export function registraSalva(fn) {
  salva = fn;
  return () => { if (salva === fn) salva = null; };
}

function vai(percorso) {
  if (!router) return false;
  if (router.currentRoute.value.path !== percorso) router.push(percorso);
  return true;
}

/** `sezione-1`…`sezione-6`, `salva`, `nuova-fattura`, `cerca`. Con un popup aperto non fa nulla. Torna true se eseguito. */
export function eseguiComando(nome) {
  if (popupAperto()) return false;
  if (nome === 'cerca') { apriRicerca(); return true; }
  if (nome === 'salva') return salva ? salva() !== false : false; // false: la pagina non può salvare ora
  if (nome === 'nuova-fattura') { router?.push(indirizzoNuovaFattura()); return Boolean(router); }
  const percorso = SEZIONI[Number(/^sezione-([1-6])$/.exec(nome)?.[1]) - 1];
  if (!percorso || (percorso === '/timesheet' && soloFatture.value)) return false;
  return vai(percorso);
}

/** Solo browser desktop: altrove le scorciatoie sono quelle dell'host, che chiama `eseguiComando`. */
export function gestisciTasto(e, mac = eMac) {
  if (capacita.piattaforma !== 'desktop') return;
  // AltGr arriva come Ctrl+Alt: escluso da entrambe le combinazioni.
  // Tastiere non latine (cirillico, greco…): vale il tasto fisico S. Su un layout latino conta solo la lettera «s»,
  // così un layout che mette un'altra lettera su quel tasto (Dvorak) non salva.
  const eS = e.key.toLowerCase() === 's' || (e.code === 'KeyS' && /^\p{L}$/u.test(e.key) && !/\p{Script=Latin}/u.test(e.key));
  if ((mac ? e.metaKey && !e.ctrlKey : e.ctrlKey && !e.metaKey) && !e.altKey && !e.shiftKey && eS) {
    e.preventDefault(); // mai la finestra «Salva pagina» del browser
    if (!e.isComposing && !e.repeat) eseguiComando('salva'); // vale anche con il cursore in un campo
    return;
  }
  const cifra = /^Digit([1-6])$/.exec(e.code)?.[1];
  if (!cifra || !e.altKey || e.ctrlKey || e.metaKey || e.shiftKey || e.isComposing) return;
  if (e.target?.isContentEditable || e.target?.matches?.('input, textarea, select')) return;
  if (eseguiComando(`sezione-${cifra}`)) e.preventDefault();
}

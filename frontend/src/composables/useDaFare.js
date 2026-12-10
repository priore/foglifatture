// «Da fare»: stato condiviso tra la card della dashboard e il contatore nel menu (una sola richiesta, riusata).
import { ref } from 'vue';
import { api } from '../services/api.js';

export const daFare = ref({ gruppi: [], totale: 0 });
export const daFareCaricato = ref(false); // almeno un caricamento riuscito
export const daFareErrore = ref('');
const VALIDITA_MS = 30_000;
let ultimo = 0;
let inCorso = null;
let seguente = null; // al più una richiesta forzata in coda, condivisa da chi la chiede

// `forza` salta l'intervallo minimo tra due richieste (dopo un'azione dell'utente).
export function caricaDaFare({ forza = false } = {}) {
  // Richiesta forzata con un'altra già in corso: ne parte una nuova dopo, così non si vedono dati precedenti all'azione.
  if (inCorso) {
    if (!forza) return inCorso;
    seguente ??= inCorso.then(() => { seguente = null; return caricaDaFare({ forza: true }); });
    return seguente;
  }
  if (!forza && Date.now() - ultimo < VALIDITA_MS) return Promise.resolve();
  inCorso = api.daFare()
    .then((r) => { daFare.value = r; daFareErrore.value = ''; daFareCaricato.value = true; ultimo = Date.now(); })
    .catch((err) => { daFareErrore.value = err.message; })
    .finally(() => { inCorso = null; });
  return inCorso;
}

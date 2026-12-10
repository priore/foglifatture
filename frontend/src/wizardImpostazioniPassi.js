// Etichette dei passi del wizard Impostazioni: condivise tra AppSidebar.vue (sotto-voci
// verticali) e ImpostazioniView.vue (titolo passo corrente), per non duplicare l'elenco.
import { computed, shallowReactive } from 'vue';
import { capacita } from './composables/useCapacita.js';

// Passi aggiunti in coda dalle estensioni (`registraPassoImpostazioni`), così gli indici dei passi precedenti non cambiano.
const PASSI_ESTESI = shallowReactive([]);
// «Login» e «Backup Automatico» escono dalla lista dove il dispositivo non li supporta: i passi si scelgono per etichetta, non per indice.
export const PASSI_IMPOSTAZIONI = computed(() => [
  'Fornitore', 'PEC', 'Percorso dati',
  ...(capacita.backupAutomatico ? ['Backup Automatico'] : []),
  'Promemoria',
  ...(capacita.loginGoogle ? ['Login'] : []),
  'AI',
  ...PASSI_ESTESI.filter((p) => p.visibile()).map((p) => p.nome),
  // In coda, così gli indici dei passi precedenti (link `?passo=N` già in giro) non cambiano.
  'Regole fiscali',
]);

// `?passo=` è l'indice del passo oppure il suo nome (link nativi, dove l'elenco dei passi dipende dal dispositivo). Valore non valido: primo passo.
export function indicePasso(q) {
  if (typeof q !== 'string') return 0;
  const n = /^\d+$/.test(q) ? Number(q) : PASSI_IMPOSTAZIONI.value.indexOf(q);
  return Number.isInteger(n) && n >= 0 && n < PASSI_IMPOSTAZIONI.value.length ? n : 0;
}

// Gli step "Login" (Google) e "AI" gestiscono da sé il proprio salvataggio (scrivono su .env, non su config.json).
// "Percorso dati" ha il Salva come gli altri: la scelta della cartella cloud si applica da lì (il passo espone `salva()`).
export const PASSI_AUTOSALVANTI = ['Login', 'AI', 'Regole fiscali'];

// Sottotitolo mostrato sotto "Impostazioni", specifico per ogni passo del wizard.
export const DESCRIZIONI_PASSI = {
  Fornitore: 'Anagrafica, regime forfettario, INPS, bollo virtuale, dati di pagamento e wallet',
  PEC: 'Casella PEC per invio e ricezione fatture SDI',
  'Percorso dati': 'Cartella dove sono salvati timesheet, fatture e configurazione',
  'Backup Automatico': 'Backup automatico cifrato dei dati',
  Promemoria: 'Avviso fine mese per ore non registrate',
  Login: 'Accesso con Google',
  AI: 'Assistente AI: scegli il servizio da usare',
  'Regole fiscali': 'Aliquote, soglie e contributi dell\'anno, con aggiornamenti e fonti',
};

// Un passo extra: { nome, descrizione, componente, visibile: () => boolean, autosalvante }.
export function registraPassoImpostazioni({ nome, descrizione, componente, visibile = () => true, autosalvante = false }) {
  PASSI_ESTESI.push({ nome, componente, visibile });
  DESCRIZIONI_PASSI[nome] = descrizione;
  if (autosalvante) PASSI_AUTOSALVANTI.push(nome);
}

export const componentePasso = (nome) => PASSI_ESTESI.find((p) => p.nome === nome)?.componente;

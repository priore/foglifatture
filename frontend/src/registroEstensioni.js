// Punti di aggancio per i moduli opzionali di `src/estensioni/`: se la cartella manca, i campi restano vuoti e nulla cambia.
import { shallowReactive } from 'vue';

export const registro = shallowReactive({
  shell: null, // { componente, router } che sostituisce App.vue e il router del desktop, scelta una sola volta in main.js
  archivioCloud: null, // componente mostrato in Percorso dati al posto delle cartelle dei client cloud
  selettoreCartella: null, // componente v-model (percorso) che sostituisce il campo di testo di una cartella, con pannello nativo
  avvisoNotifiche: null, // componente mostrato in Promemoria sotto l'interruttore delle notifiche
  timesheetGriglia: null, // componente ({ giorni }) che sostituisce la griglia del Timesheet
  btcRegistroAzioni: null, // componente ({ anno, avvisi } → emette `cambiato`, espone `apri()` e `etichettaAvviso`) accanto ai pulsanti del registro Bitcoin
  btcControlloAnno: null, // componente ({ riepilogo, annoAperto, etichettaConferma } → emette `conferma(anni)` o `annulla`) mostrato prima di un import i cui movimenti cadono in un altro anno
  btcImportAzioni: null, // componente senza proprietà (emette `cambiato`) mostrato sopra le proposte dell'import Bitcoin
  fatturaDuplica: null, // componente ({ fattura, anno, mese, clienteId, clienti } → emette `duplica({ anno, mese, clienteId, importo, descrizione })`) nella card «Fattura definitiva», solo con la fattura già generata
  fatturaRate: null, // componente (v-model rate [{ scadenza, importo }] | null, { totale, dataFattura, generata, disabled }) nella card «Fattura definitiva»: le rate vanno nel corpo di «Genera»
  fattureSolleciti: null, // componente ({ fatture } → emette `cambiato`) sopra la tabella «Fatture da incassare»: crediti per cliente e testo di sollecito
  invioPosta: null, // async ({ pdfBlob, nomeFile, email, oggetto, corpo, contesto }) => { messaggio } | null: invio diretto del PDF al cliente; null = non applicabile, resta il compositore di sistema
  postaImpostazioni: null, // componente senza proprietà sotto la configurazione PEC: casella di posta in uscita e traccia degli invii
});

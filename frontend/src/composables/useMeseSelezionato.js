import { ref } from 'vue';

// Mese selezionato, condiviso (singleton di modulo) tra Timesheet e Fatture come l'anno: passando dalle ore alla fattura
// si resta sullo stesso mese, finché l'app resta aperta.
export const meseSelezionato = ref(new Date().getMonth() + 1);

/** «Nuova fattura»: il mese di oggi scritto nell'indirizzo, così vale anche dove /fattura da solo apre altro. */
export const indirizzoNuovaFattura = (oggi = new Date()) => ({ path: '/fattura', query: { anno: oggi.getFullYear(), mese: oggi.getMonth() + 1 } });

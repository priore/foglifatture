// Termini d'uso: `null` finché non si sa, poi `{ testo, accettati }`. Condiviso così la prima configurazione guidata
// aspetta che siano accettati (o che non servano) prima di aprirsi sopra la modale dei termini.
import { ref } from 'vue';

export const termini = ref(null);

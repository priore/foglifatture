// La card «Per iniziare» si ricarica quando qualcosa che la riguarda cambia senza cambiare pagina (per esempio la prima configurazione guidata).
import { ref } from 'vue';

export const perIniziareVersione = ref(0);
export const aggiornaPerIniziare = () => { perIniziareVersione.value += 1; };

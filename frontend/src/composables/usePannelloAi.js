// Pannello laterale dell'assistente AI: aperto da qualsiasi pagina, la conversazione resta tra una pagina e l'altra.
import { ref } from 'vue';

export const pannelloAiAperto = ref(false);
export const apriPannelloAi = () => { pannelloAiAperto.value = true; };
export const chiudiPannelloAi = () => { pannelloAiAperto.value = false; };

<script setup>
// Assistente AI a pannello laterale, montato una sola volta in App.vue: resta montato anche chiuso (v-show),
// così la conversazione non si perde cambiando pagina. Il pulsante per aprirlo sta nel menu (AppSidebar).
import { ref, watch, nextTick, onBeforeUnmount } from 'vue';
import { pannelloAiAperto, chiudiPannelloAi } from '../../composables/usePannelloAi.js';
import ChatAi from '../ChatAi.vue';

const chiudi = ref(null);
// ChatAi si monta alla prima apertura (nessuna attività prima) e poi resta montato: la conversazione si conserva.
const montato = ref(false);
watch(pannelloAiAperto, (aperto) => { if (aperto) montato.value = true; }, { immediate: true });
const esc = (e) => { if (e.key === 'Escape' && !document.querySelector('.cal-overlay, .modal-overlay, .ai-overlay')) chiudiPannelloAi(); };
watch(pannelloAiAperto, async (aperto, prima) => {
  document[aperto ? 'addEventListener' : 'removeEventListener']('keydown', esc);
  await nextTick();
  if (aperto) chiudi.value?.focus();
  else if (prima) document.getElementById('apri-assistente-ai')?.focus();
}, { immediate: true });
onBeforeUnmount(() => document.removeEventListener('keydown', esc));
</script>

<template>
  <aside v-show="pannelloAiAperto" class="ai-pannello" role="complementary" aria-label="Assistente AI">
    <div class="ai-pannello-testa">
      <strong>Assistente AI</strong>
      <button ref="chiudi" type="button" class="btn btn-warn" aria-label="Chiudi l'assistente AI" @click="chiudiPannelloAi">Chiudi</button>
    </div>
    <ChatAi v-if="montato" />
  </aside>
</template>

<style scoped>
/* Sotto popup, conferme e ricerca (z-index 100 e oltre). */
.ai-pannello { position: fixed; top: 0; right: 0; bottom: 0; z-index: var(--z-pannello); width: min(var(--larghezza-pannello), 100vw); overflow-y: auto; background: var(--card); border-left: var(--bordo-sottile) solid var(--line); padding: var(--gap-md); }
.ai-pannello-testa { display: flex; align-items: center; justify-content: space-between; gap: var(--gap-md); margin-bottom: var(--gap-md); }
</style>

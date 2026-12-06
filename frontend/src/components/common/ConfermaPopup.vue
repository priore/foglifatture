<script setup>
// Popup unico per conferme e avvisi (vedi composables/useConferma.js), montato in App.vue.
import { onMounted, onUnmounted } from 'vue';
import { richiesta, chiudiRichiesta } from '../../composables/useConferma.js';

// In fase di cattura e fermando l'evento: Esc chiude solo la conferma, non anche il popup che sta sotto.
const alTasto = (e) => { if (e.key === 'Escape' && richiesta.value) { e.stopImmediatePropagation(); chiudiRichiesta(false); } };
onMounted(() => window.addEventListener('keydown', alTasto, true));
onUnmounted(() => window.removeEventListener('keydown', alTasto, true));
</script>

<template>
  <Teleport to="body">
    <div v-if="richiesta" class="cal-overlay" @click.self="chiudiRichiesta(false)">
      <div class="cal-box conferma-box" role="alertdialog" aria-modal="true" :aria-label="richiesta.titolo">
        <h2 class="cal-titolo">{{ richiesta.titolo }}</h2>
        <p class="conferma-messaggio">{{ richiesta.messaggio }}</p>
        <div class="modal-actions">
          <button type="button" class="btn btn-ok" @click="chiudiRichiesta(richiesta.tre ? 'ok' : true)">{{ richiesta.ok }}</button>
          <button v-if="richiesta.alternativa" type="button" class="btn btn-blue" @click="chiudiRichiesta('alternativa')">{{ richiesta.alternativa }}</button>
          <button v-if="richiesta.annulla" type="button" class="btn btn-warn" @click="chiudiRichiesta(false)">{{ richiesta.annulla }}</button>
        </div>
      </div>
    </div>
  </Teleport>
</template>

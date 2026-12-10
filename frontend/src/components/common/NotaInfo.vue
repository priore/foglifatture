<script setup>
// Nota di legge o di metodo che si apre a richiesta: un pulsante «i» invece di un testo sempre in vista.
import { ref, useId } from 'vue';
defineProps({ titolo: { type: String, default: 'Note' } });
const aperta = ref(false);
const idTesto = useId();
</script>

<template>
  <div class="nota-info">
    <button type="button" class="nota-info-pulsante" :aria-expanded="aperta" :aria-controls="idTesto" @click="aperta = !aperta">
      <span class="nota-info-i" aria-hidden="true">i</span><span>{{ titolo }}</span>
    </button>
    <div v-show="aperta" :id="idTesto" class="note-legal nota-info-testo"><slot /></div>
  </div>
</template>

<style scoped>
.nota-info-pulsante { display: inline-flex; align-items: center; gap: var(--gap-sm); background: none; border: 0; padding: 0; color: var(--muted); font: inherit; font-size: var(--font-size-sm); cursor: pointer; }
.nota-info-i { display: inline-flex; align-items: center; justify-content: center; width: var(--icona-aiuto); height: var(--icona-aiuto); border: var(--bordo-sottile) solid var(--line); border-radius: var(--radius-circle); font-size: var(--font-size-xs); font-weight: 700; }
.nota-info { margin-top: var(--gap-md); }
.nota-info-testo { margin: var(--gap-sm) 0 0; }
</style>

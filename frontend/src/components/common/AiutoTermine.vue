<script setup>
// Aiuto «?» per un termine tecnico: si apre al passaggio del mouse, alla tastiera o al tocco. Il testo viene dal glossario condiviso.
import { ref, computed, useId, watch, onBeforeUnmount } from 'vue';
import { GLOSSARIO } from '../../glossario.js';
const props = defineProps({ termine: { type: String, required: true } });
const voce = computed(() => GLOSSARIO[props.termine]);
const aperto = ref(false);
const idTesto = useId();
const radice = ref(null);
// Su tocco il focus non è garantito (WebKit): chiude anche un tocco fuori o Esc ovunque.
function fuori(e) { if (!radice.value?.contains(e.target)) aperto.value = false; }
function esc(e) { if (e.key === 'Escape') aperto.value = false; }
watch(aperto, (v) => {
  const f = v ? 'addEventListener' : 'removeEventListener';
  document[f]('pointerdown', fuori);
  document[f]('keydown', esc);
});
onBeforeUnmount(() => { document.removeEventListener('pointerdown', fuori); document.removeEventListener('keydown', esc); });
</script>

<template>
  <span v-if="voce" ref="radice" class="aiuto-termine" @mouseenter="aperto = true" @mouseleave="aperto = false">
    <button type="button" class="aiuto-termine-pulsante" :aria-label="`Che cos'è: ${voce.tecnico}`" :aria-expanded="aperto" :aria-describedby="idTesto" @click.stop.prevent="aperto = true" @focus="aperto = true" @blur="aperto = false">?</button>
    <span v-show="aperto" :id="idTesto" role="tooltip" class="aiuto-termine-testo"><strong>{{ voce.tecnico }}</strong> — {{ voce.testo }}</span>
  </span>
</template>

<style scoped>
.aiuto-termine { position: relative; display: inline-block; margin-left: var(--gap-sm); }
.aiuto-termine-pulsante { display: inline-flex; align-items: center; justify-content: center; width: var(--icona-aiuto); height: var(--icona-aiuto); padding: 0; background: none; border: var(--bordo-sottile) solid var(--line); border-radius: var(--radius-circle); color: var(--muted); font: inherit; font-size: var(--font-size-xs); font-weight: 700; cursor: pointer; }
.aiuto-termine-testo { position: absolute; z-index: 20; left: 0; top: 100%; margin-top: var(--gap-sm); width: max-content; max-width: 18rem; padding: var(--gap-sm) var(--gap-md); background: var(--card); border: var(--bordo-sottile) solid var(--line); border-radius: var(--radius-md); font-size: var(--font-size-sm); font-weight: 400; text-transform: none; color: var(--ink); white-space: normal; }
</style>

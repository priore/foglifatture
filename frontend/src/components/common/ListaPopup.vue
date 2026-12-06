<script setup>
// Lista di scelta a popup centrato, condivisa da SelectField e ClienteSwitcher.
// Casella di ricerca automatica sopra `SOGLIA_RICERCA` voci; il valore cambia solo con OK,
// tap fuori / Esc / Annulla chiudono senza selezione.
import { ref, computed, onMounted, onUnmounted, nextTick } from 'vue';
import { useTouch } from '../../composables/useTouch.js';
import { iniziale, inizialiDi } from '../../composables/useIniziali.js';
const SOGLIA_RICERCA = 8;
const props = defineProps({
  // [{ value, label, disabled?, descrizione? }] oppure intestazione di gruppo [{ gruppo: true, label }]
  voci: { type: Array, required: true },
  modelValue: { default: null },
  titolo: { type: String, required: true },
  descrizione: { type: String, default: '' },
});
const emit = defineEmits(['conferma', 'chiudi']);

const bozza = ref(props.modelValue);
const ricerca = ref('');
const inputRicerca = ref(null);
const lista = ref(null);

const conRicerca = computed(() => props.voci.filter((v) => !v.gruppo && !v.disabled).length > SOGLIA_RICERCA);
const lettera = ref('');
const iniziali = computed(() => inizialiDi(props.voci.filter((v) => !v.gruppo && !v.disabled).map((v) => v.label)));
const visibili = computed(() => {
  const q = ricerca.value.trim().toLowerCase();
  if (!q && !lettera.value) return props.voci;
  return props.voci.filter((v) => !v.gruppo && !v.disabled
    && (!lettera.value || iniziale(v.label) === lettera.value)
    && (!q || String(v.label).toLowerCase().includes(q)));
});
const haSelezione = computed(() => props.voci.some((v) => !v.gruppo && v.value === bozza.value));

const { isTouch } = useTouch();
const alTasto = (e) => { if (e.key === 'Escape') emit('chiudi'); };
onMounted(() => {
  window.addEventListener('keydown', alTasto);
  nextTick(() => {
    // Al tocco la tastiera a schermo si aprirebbe subito e coprirebbe la lista: la ricerca si attiva con un tocco.
    if (conRicerca.value && !isTouch.value) inputRicerca.value?.focus();
    lista.value?.querySelector('.selezionata')?.scrollIntoView({ block: 'center' });
  });
});
onUnmounted(() => window.removeEventListener('keydown', alTasto));
</script>

<template>
  <Teleport to="body">
    <div class="cal-overlay" @click.self="emit('chiudi')">
      <button v-if="conRicerca" type="button" class="schermo-chiudi" aria-label="Chiudi" @click="emit('chiudi')">✕</button>
      <div class="cal-box lista-box" :class="{ 'schermo-intero': conRicerca }" role="dialog" aria-modal="true" :aria-label="titolo">
        <h2 class="cal-titolo">{{ titolo }}</h2>
        <p v-if="descrizione" class="cal-descrizione">{{ descrizione }}</p>
        <input v-if="conRicerca" ref="inputRicerca" v-model="ricerca" type="search" class="lista-ricerca" placeholder="Cerca…" aria-label="Cerca nella lista">
        <div v-if="conRicerca" class="lista-iniziali" role="group" aria-label="Filtra per iniziale">
          <button v-for="l in iniziali" :key="l" type="button" class="lista-iniziale" :class="{ attiva: l === lettera }" :aria-pressed="l === lettera" @click="lettera = lettera === l ? '' : l">{{ l }}</button>
        </div>
        <ul ref="lista"class="lista-voci" role="listbox">
          <template v-for="(v, i) in visibili" :key="i">
            <li v-if="v.gruppo" class="lista-gruppo">{{ v.label }}</li>
            <li v-else-if="v.disabled" class="lista-gruppo">{{ v.label }}</li>
            <li v-else>
              <button type="button" role="option" class="lista-voce" :class="{ selezionata: v.value === bozza }" :aria-selected="v.value === bozza" @click="bozza = v.value" @dblclick="emit('conferma', v.value)">{{ v.label || '—' }}<small v-if="v.descrizione" class="lista-voce-descr">{{ v.descrizione }}</small></button>
            </li>
          </template>
          <li v-if="!visibili.length" class="lista-gruppo">Nessun risultato.</li>
        </ul>
        <div class="modal-actions">
          <button type="button" class="btn btn-ok" :disabled="!haSelezione" @click="emit('conferma', bozza)">OK</button>
          <button type="button" class="btn btn-warn" @click="emit('chiudi')">Annulla</button>
        </div>
      </div>
    </div>
  </Teleport>
</template>

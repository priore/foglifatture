<script setup>
// «Completa i dati»: prima di scaricare l'XML o inviare allo SDI, un solo popup con i soli dati anagrafici ancora vuoti
// (fornitore e cliente). Salva e il chiamante ripete l'azione. Il controllo completo resta quello del backend.
import { ref, computed, onMounted, nextTick } from 'vue';
import ModuloPopup from './common/ModuloPopup.vue';
import { api } from '../services/api.js';
import { erroriCampiMancanti } from '../composables/primaConfigurazione.js';

const props = defineProps({
  mancanti: { type: Array, required: true }, // [{ sezione, campo, etichetta }]
  clienteId: { type: String, required: true },
  clienteDenominazione: { type: String, default: '' },
  clienteEstero: { type: Boolean, default: false },
});
const emit = defineEmits(['salvato', 'chiudi']);

const valori = ref({});
const errori = ref({});
const errore = ref('');
const inCorso = ref(false);
const AIUTI = {
  codiceFiscale: 'Sedici caratteri, o undici cifre per una società', cap: 'Cinque cifre', provincia: 'Sigla di due lettere, per esempio MI',
  partitaIva: 'Undici cifre', codiceDestinatarioSdi: 'Sette caratteri, oppure 0000000 se il cliente riceve via PEC',
};
// Per un cliente estero l'identificativo fiscale non ha undici cifre: l'aiuto cambia con il formato.
const aiuto = (sezione, campo) => (props.clienteEstero && sezione === 'cliente' && campo === 'partitaIva' ? 'Lettere e numeri senza il prefisso del paese, fino a 28 caratteri' : AIUTI[campo] || '');
// Dopo un errore il focus va al primo campo da correggere: con molti campi l'errore non resta fuori vista.
const focusPrimoErrore = async () => { await nextTick(); document.querySelector('.modulo-box [aria-invalid="true"]')?.focus(); };
onMounted(async () => { await nextTick(); document.querySelector('.modulo-box input')?.focus(); }); // Invio e tastiera funzionano subito
const gruppi = computed(() => [
  { sezione: 'fornitore', titolo: 'I tuoi dati', campi: props.mancanti.filter((m) => m.sezione === 'fornitore') },
  { sezione: 'cliente', titolo: `Cliente${props.clienteDenominazione ? `: ${props.clienteDenominazione}` : ''}`, campi: props.mancanti.filter((m) => m.sezione === 'cliente') },
].filter((g) => g.campi.length));

async function salva() {
  errori.value = erroriCampiMancanti(props.mancanti, valori.value, { clienteEstero: props.clienteEstero });
  if (Object.keys(errori.value).length) return void focusPrimoErrore();
  inCorso.value = true; errore.value = '';
  try {
    const config = await api.getConfig();
    const per = (sezione) => Object.fromEntries(props.mancanti.filter((m) => m.sezione === sezione).map((m) => [m.campo, String(valori.value[`${sezione}.${m.campo}`]).trim()]));
    const clienti = config.clienti.map((c) => (c.id === props.clienteId ? { ...c, ...per('cliente') } : c));
    await api.saveConfig({ fornitore: per('fornitore'), clienti });
    emit('salvato');
  } catch (e) {
    errore.value = e.message;
  } finally {
    inCorso.value = false;
  }
}
</script>

<template>
  <ModuloPopup titolo="Completa i dati" descrizione="Per scaricare o inviare la fattura servono ancora questi dati." come-form @invia="salva" @chiudi="emit('chiudi')">
    <template v-for="g in gruppi" :key="g.sezione">
      <h3 class="completa-gruppo">{{ g.titolo }}</h3>
      <template v-for="m in g.campi" :key="m.campo">
        <label class="completa-campo" :for="`completa-${g.sezione}-${m.campo}`">{{ m.etichetta }}</label>
        <input :id="`completa-${g.sezione}-${m.campo}`" v-model="valori[`${g.sezione}.${m.campo}`]" @input="delete errori[`${g.sezione}.${m.campo}`]" type="text" autocomplete="off" :class="{ 'campo-non-valido': errori[`${g.sezione}.${m.campo}`] }" :aria-invalid="Boolean(errori[`${g.sezione}.${m.campo}`])" />
        <p v-if="errori[`${g.sezione}.${m.campo}`]" class="completa-aiuto errore">{{ errori[`${g.sezione}.${m.campo}`] }}</p>
        <p v-if="aiuto(g.sezione, m.campo)" class="completa-aiuto">{{ aiuto(g.sezione, m.campo) }}</p>
      </template>
    </template>
    <p v-if="errore" class="completa-aiuto errore" role="alert">{{ errore }}</p>
    <template #azioni>
      <button type="submit" class="btn btn-ok" :disabled="inCorso">Salva</button>
      <button type="button" class="btn btn-warn" @click="emit('chiudi')">Annulla</button>
    </template>
  </ModuloPopup>
</template>

<style scoped>
.completa-gruppo { margin: var(--gap-md) 0 0; padding-top: var(--gap-sm); border-top: 1px solid var(--line); font-size: var(--font-size-xs); font-weight: 700; text-transform: uppercase; letter-spacing: .04em; color: var(--muted); }
.completa-gruppo:first-child { margin-top: 0; padding-top: 0; border-top: 0; }
.completa-campo { font-weight: 600; font-size: var(--font-size-sm); }
.completa-aiuto { margin: 0; font-size: var(--font-size-xs); color: var(--muted); }
.completa-aiuto.errore { color: var(--warn); }
</style>

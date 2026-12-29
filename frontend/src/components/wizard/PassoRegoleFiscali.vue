<script setup>
// Regole fiscali in Impostazioni: riepilogo dell'anno scelto e verifica/conferma degli aggiornamenti (StepRegoleFiscali).
import { ref, watch, onMounted } from 'vue';
import { api } from '../../services/api.js';
import { annoSelezionato } from '../../composables/useAnnoSelezionato.js';
import { formattaEuro, MESI_BREVI } from '../../composables/useFormati.js';
import StepRegoleFiscali from './StepRegoleFiscali.vue';

const regoleAnno = ref(null);
const errore = ref('');
let richiesta = 0; // una risposta lenta di un anno precedente non sovrascrive quella attuale
async function carica() {
  const mia = ++richiesta;
  try {
    const r = await api.regoleFiscaliAnno(annoSelezionato.value);
    if (mia === richiesta) { regoleAnno.value = r; errore.value = ''; }
  } catch (e) {
    if (mia === richiesta) { regoleAnno.value = null; errore.value = `Regole dell'anno non disponibili: ${e.message}`; }
  }
}
onMounted(carica);
watch(annoSelezionato, carica);
const scadenza = ({ mese, giorno }) => `${giorno} ${MESI_BREVI[mese - 1]}`;
</script>

<template>
  <div class="regole-fiscali-wrapper">
    <p v-if="errore" class="nota-errore">{{ errore }}</p>
    <div v-if="regoleAnno" class="card">
      <div class="card-head"><span class="card-head-titolo"><h2>Regole fiscali {{ regoleAnno.anno }}</h2></span></div>
      <div class="card-body">
        <div class="mini-stat-row">
          <div class="mini-stat"><span class="mini-stat-label">Aliquota ordinaria / ridotta</span><span class="mini-stat-value">{{ regoleAnno.forfettario.aliquotaOrdinaria }}% / {{ regoleAnno.forfettario.aliquotaRidotta }}%</span></div>
          <div class="mini-stat"><span class="mini-stat-label">Soglie ricavi</span><span class="mini-stat-value">{{ formattaEuro(regoleAnno.forfettario.sogliaAnnua) }} / {{ formattaEuro(regoleAnno.forfettario.sogliaUscitaImmediata) }}</span></div>
          <div class="mini-stat"><span class="mini-stat-label">Saldo e I acconto</span><span class="mini-stat-value">{{ scadenza(regoleAnno.scadenze.saldoPrimoAcconto) }}</span></div>
          <div class="mini-stat"><span class="mini-stat-label">II acconto</span><span class="mini-stat-value">{{ scadenza(regoleAnno.scadenze.secondoAcconto) }}</span></div>
          <div class="mini-stat"><span class="mini-stat-label">Gestione separata INPS</span><span class="mini-stat-value">{{ regoleAnno.inpsGestioneSeparata.aliquota }}%</span></div>
        </div>
      </div>
    </div>
    <StepRegoleFiscali @confermata="carica" />
  </div>
</template>

<style scoped>
.mini-stat-row { display: flex; gap: var(--gap-lg); flex-wrap: wrap; }
.mini-stat { flex: 1; min-width: 8.75rem; background: var(--ground); border: var(--bordo-sottile) solid var(--line); border-radius: var(--radius-md); padding: var(--gap-sm) var(--gap-lg); display: flex; flex-direction: column; gap: var(--gap-2xs); }
.mini-stat-label { font-size: var(--font-size-2xs); color: var(--muted); text-transform: uppercase; }
.mini-stat-value { font-size: var(--font-size-md); font-weight: 700; color: var(--ink); }
</style>

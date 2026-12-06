<script setup>
// Dettaglio di un movimento BTC del registro, a schede: sola lettura. Tap fuori / Esc / Chiudi chiudono.
import { ref } from 'vue';
import ModuloPopup from './common/ModuloPopup.vue';
import { maschera } from '../composables/mascheraIndirizzo.js';

const props = defineProps({ movimento: { type: Object, required: true } });
defineEmits(['chiudi']);

const SAT = 1e8;
const m = props.movimento;
const entrata = m.direzione === 'in';
const eur = (n) => new Intl.NumberFormat('it-IT', { style: 'currency', currency: 'EUR' }).format(n ?? 0);
const btc = (sat) => (sat / SAT).toFixed(8);
const dataIt = (iso) => iso.split('-').reverse().join('/');
// Cambio: quello registrato, altrimenti il rapporto euro/BTC del movimento (solo se c'è un importo).
const cambio = m.dett?.cambioEurBtc ?? (m.euro > 0 ? m.euro / (m.satoshi / SAT) : null);

const copiato = ref('');
async function copia(chiave, valore) {
  try {
    await navigator.clipboard.writeText(valore);
    copiato.value = chiave;
    setTimeout(() => { if (copiato.value === chiave) copiato.value = ''; }, 1500);
  } catch { /* appunti non disponibili: il valore resta leggibile nel link */ }
}
const wallet = m.dett?.custodia || m.dett?.exchange || '';
</script>

<template>
  <ModuloPopup :titolo="entrata ? 'Ingresso BTC' : 'Uscita BTC'" @chiudi="$emit('chiudi')">
    <div class="det">
      <div class="det-testa">
        <span class="det-btc" :class="entrata ? 'pos' : 'neg'">{{ entrata ? '+' : '−' }}{{ btc(m.satoshi) }} BTC</span>
        <span class="det-sotto">{{ m.tipo }} · {{ dataIt(m.data) }}</span>
      </div>

      <dl class="det-scheda">
        <div><dt>Origine</dt><dd>{{ m.origine }}</dd></div>
        <div><dt>{{ entrata ? 'Costo' : 'Ricavo' }}</dt><dd>{{ eur(m.euro) }}</dd></div>
        <div v-if="cambio"><dt>Cambio EUR/BTC</dt><dd>{{ eur(cambio) }}<small v-if="m.dett?.fonteCambio"> · {{ m.dett.fonteCambio }}</small></dd></div>
        <div v-if="m.dett?.feeSatoshi"><dt>Commissione</dt><dd>{{ btc(m.dett.feeSatoshi) }} BTC</dd></div>
        <div v-if="m.plusvalenza != null"><dt>{{ m.plusvalenza >= 0 ? 'Plusvalenza' : 'Minusvalenza' }}</dt><dd :class="m.plusvalenza >= 0 ? 'pos' : 'neg'">{{ eur(m.plusvalenza) }}</dd></div>
        <div v-else-if="m.nota"><dt>Stato</dt><dd>{{ m.nota }}</dd></div>
      </dl>

      <dl v-if="wallet || m.dett?.indirizzo || m.txid" class="det-scheda">
        <div v-if="wallet"><dt>Wallet / exchange</dt><dd>{{ wallet }}</dd></div>
        <div v-if="m.dett?.indirizzo">
          <dt>Indirizzo</dt>
          <dd><code :title="m.dett.indirizzo">{{ maschera(m.dett.indirizzo) }}</code>
            <button type="button" class="det-copia" :aria-label="`Copia indirizzo`" @click="copia('ind', m.dett.indirizzo)">{{ copiato === 'ind' ? 'Copiato' : 'Copia' }}</button></dd>
        </div>
        <div v-if="m.txid">
          <dt>TXID</dt>
          <dd><a :href="`https://www.blockchain.com/it/explorer/transactions/btc/${m.txid}`" target="_blank" rel="noopener noreferrer" :title="m.txid">{{ maschera(m.txid) }}</a>
            <button type="button" class="det-copia" aria-label="Copia TXID" @click="copia('tx', m.txid)">{{ copiato === 'tx' ? 'Copiato' : 'Copia' }}</button></dd>
        </div>
      </dl>

      <dl v-if="m.dett?.note" class="det-scheda">
        <div><dt>Note</dt><dd>{{ m.dett.note }}</dd></div>
      </dl>
    </div>
    <template #azioni>
      <button type="button" class="btn btn-blue" @click="$emit('chiudi')">Chiudi</button>
    </template>
  </ModuloPopup>
</template>

<style scoped>
.det { display: flex; flex-direction: column; gap: var(--gap-md); }
.det-testa { display: flex; flex-direction: column; gap: 2px; align-items: center; text-align: center; padding: 6px 0; }
.det-btc { font-size: var(--font-size-xl, 1.4rem); font-weight: 700; }
.det-sotto { font-size: var(--font-size-xs); color: var(--muted); text-transform: capitalize; }
.det-scheda { margin: 0; background: var(--ground); border: 1px solid var(--line); border-radius: var(--radius-md); padding: 4px 12px; }
.det-scheda > div { display: flex; justify-content: space-between; align-items: baseline; gap: 12px; padding: 8px 0; }
.det-scheda > div + div { border-top: 1px solid var(--line); }
.det-scheda dt { color: var(--muted); font-size: var(--font-size-xs); }
.det-scheda dd { margin: 0; text-align: right; font-weight: 600; overflow-wrap: anywhere; }
.det-scheda dd small { font-weight: 400; color: var(--muted); }
.det-copia { margin-left: 8px; background: none; border: none; cursor: pointer; color: var(--accent); font: inherit; font-size: var(--font-size-xs); padding: 0; }
.pos { color: var(--ok); }
.neg { color: var(--warn); }
</style>

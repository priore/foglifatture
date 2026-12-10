<script setup>
import { annoSelezionato } from '../composables/useAnnoSelezionato.js';
import SelectField from '../components/common/SelectField.vue';
// Vista Bitcoin: situazione dell'anno (BtcSituazione), registro movimenti BTC (FP-012) e import transazioni (FP-014).
import { ref } from 'vue';
import BtcRegistro from '../components/BtcRegistro.vue';
import BtcImport from '../components/BtcImport.vue';
import BtcSituazione from '../components/BtcSituazione.vue';

const anni = Array.from({ length: 6 }, (_, i) => new Date().getFullYear() - i);
const versioneRegistro = ref(0); // cambia quando una proposta confermata aggiunge movimenti
const situazione = ref(null);
function importato() {
  versioneRegistro.value++;
  situazione.value?.ricarica();
}
</script>

<template>
  <div>
    <div class="page-head">
      <div><h1>Bitcoin</h1><p>Registro movimenti, plusvalenze e import delle transazioni</p></div>
      <div class="page-head-actions">
        <SelectField titolo="Anno" descrizione="Anno delle operazioni da mostrare" v-model.number="annoSelezionato" class="status" aria-label="Anno">
          <option v-for="a in anni" :key="a" :value="a">{{ a }}</option>
        </SelectField>
      </div>
    </div>

    <BtcSituazione ref="situazione" />

    <div class="card">
      <div class="card-head"><span class="card-head-titolo"><h2>Registro BTC</h2></span></div>
      <div class="card-body"><BtcRegistro :key="versioneRegistro" :anno="annoSelezionato" @cambiato="situazione?.ricarica()" /></div>
    </div>

    <div class="card">
      <div class="card-head"><span class="card-head-titolo"><h2>Importa BTC</h2></span></div>
      <div class="card-body"><BtcImport @cambiato="importato" /></div>
    </div>
  </div>
</template>

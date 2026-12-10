<script setup>
// Wizard di configurazione: fornitore (anagrafica, fiscali, pagamento), PEC.
// I dati vengono salvati sul backend (config.json) al "Salva".
import { ref, computed, onMounted } from 'vue';
import StatoPagina from '../components/common/StatoPagina.vue';
import { useRoute, useRouter, onBeforeRouteUpdate } from 'vue-router';
import StepFornitore from '../components/wizard/StepFornitore.vue';
import StepPec from '../components/wizard/StepPec.vue';
import StepBackup from '../components/wizard/StepBackup.vue';
import StepPercorsoDati from '../components/wizard/StepPercorsoDati.vue';
import StepPromemoria from '../components/wizard/StepPromemoria.vue';
import StepGoogleAuth from '../components/wizard/StepGoogleAuth.vue';
import StepAI from '../components/wizard/StepAI.vue';
import PassoRegoleFiscali from '../components/wizard/PassoRegoleFiscali.vue';
import { api } from '../services/api.js';
import { PASSI_IMPOSTAZIONI, PASSI_AUTOSALVANTI, DESCRIZIONI_PASSI, componentePasso, indicePasso } from '../wizardImpostazioniPassi.js';

const PASSI = PASSI_IMPOSTAZIONI; // computed: le estensioni possono aggiungere passi in coda
const route = useRoute();
const router = useRouter();
// Il passo attivo vive nella query string (?passo=N) invece che in uno stato locale,
// così le sotto-voci verticali in AppSidebar possono linkarci direttamente con router-link.
const passoAttivo = computed({
  get: () => indicePasso(route.query.passo),
  set: (n) => router.push({ query: { ...route.query, passo: n } }),
});
// Titolo nelle shell compatte: «Passo - Scheda» per i passi che hanno schede interne (scelte dal foglio nativo con `?sub=`).
const SCHEDE_PASSO = {
  Fornitore: { Anagrafica: 'Anagrafica', Fiscale: 'Fiscale', Fatturazione: 'Fatturazione' },
  AI: { gemini: 'Gemini', copilot: 'Copilot', claude: 'Claude', groq: 'Groq', locale: 'Locale' },
};
const titoloCompatto = computed(() => {
  const passo = PASSI.value[passoAttivo.value];
  const schede = SCHEDE_PASSO[passo];
  if (!schede) return passo;
  return `${passo} - ${schede[route.query.sub] ?? Object.values(schede)[0]}`;
});
const config = ref(null);
const messaggio = ref('');
const errore = ref('');
const passoRef = ref(null); // il passo può esporre `salva()` per applicare scelte che non stanno in config.json

async function carica() {
  errore.value = '';
  try { config.value = await api.getConfig(); } catch (err) { errore.value = err.message; }
}
onMounted(carica);

// Restituisce false se il passo ha rinunciato (annullo nel popup) o il salvataggio è fallito: il chiamante non procede.
async function salva() {
  messaggio.value = 'Salvataggio…';
  try {
    if ((await passoRef.value?.salva?.()) === false) {
      messaggio.value = '';
      return false;
    }
    config.value = await api.saveConfig(config.value);
    // Il backup automatico ha un proprio scheduler in background: va riavviato esplicitamente
    // dopo ogni salvataggio, altrimenti un cambio di cadenza/path richiederebbe il riavvio del server.
    config.value.backup = await api.salvaImpostazioniBackup(config.value.backup);
    config.value.reminder = await api.salvaImpostazioniReminder(config.value.reminder);
    messaggio.value = 'Salvato';
    return true;
  } catch (err) {
    messaggio.value = `Errore: ${err.message}`;
    return false;
  } finally {
    setTimeout(() => (messaggio.value = ''), 2000);
  }
}

function eAutosalvante(passo) {
  return PASSI_AUTOSALVANTI.includes(PASSI.value[passo]);
}

// Click su una sotto-voce diversa in AppSidebar: salva il passo corrente (se non
// autosalvante) prima che la query cambi davvero, così i dati inseriti non si perdono.
onBeforeRouteUpdate(async (to, from, next) => {
  if (to.query.passo !== from.query.passo && !eAutosalvante(passoAttivo.value)) {
    await salva();
  }
  next();
});
</script>

<template>
  <div v-if="config">
    <div class="page-head">
      <div><h1><span class="solo-desktop">Impostazioni</span><span class="solo-compatto">{{ titoloCompatto }}</span></h1><p>{{ DESCRIZIONI_PASSI[PASSI[passoAttivo]] }}</p></div>
    </div>

    <div class="card card-passo">
      <div class="card-head"><h2>{{ PASSI[passoAttivo] }}</h2></div>
      <div class="card-body">
        <StepFornitore v-if="PASSI[passoAttivo] === 'Fornitore'" v-model="config.fornitore" :forfettario="config.forfettario" :fatturazione="config.fatturazione" :wallet-btc="config.walletBtc" :indirizzi-noti="config.indirizziNoti" :import-btc="config.importBtc" />
        <StepPec v-else-if="PASSI[passoAttivo] === 'PEC'" v-model="config.pec" :sdi="config.sdi" />
        <StepPercorsoDati v-else-if="PASSI[passoAttivo] === 'Percorso dati'" ref="passoRef" v-model="config.dati" />
        <StepBackup v-else-if="PASSI[passoAttivo] === 'Backup Automatico'" v-model="config.backup" />
        <StepPromemoria v-else-if="PASSI[passoAttivo] === 'Promemoria'" v-model="config.reminder" :notifiche="config.notifiche" />
        <StepGoogleAuth v-else-if="PASSI[passoAttivo] === 'Login'" />
        <StepAI v-else-if="PASSI[passoAttivo] === 'AI'" />
        <PassoRegoleFiscali v-else-if="PASSI[passoAttivo] === 'Regole fiscali'" />
        <component :is="componentePasso(PASSI[passoAttivo])" v-else />

        <div v-if="!eAutosalvante(passoAttivo)" style="margin-top:20px;display:flex;justify-content:flex-end;align-items:center;gap:12px">
          <span v-if="messaggio" class="badge-mono">{{ messaggio }}</span>
          <button class="btn btn-ok" @click="salva">Salva</button>
        </div>
      </div>
    </div>
  </div>
<StatoPagina v-else :errore="errore" @riprova="carica" />
</template>

<script setup>
import { ref, watch, onMounted, onBeforeUnmount } from 'vue';
import { useRoute, useRouter } from 'vue-router';
import { collegaRouter, gestisciTasto } from './composables/useScorciatoie.js';
import AppSidebar from './components/common/AppSidebar.vue';
import PrimaConfigurazione from './components/PrimaConfigurazione.vue';
import TerminiModal from './components/common/TerminiModal.vue';
import ConfermaPopup from './components/common/ConfermaPopup.vue';
import RicercaGlobale from './components/common/RicercaGlobale.vue';
import PannelloAi from './components/common/PannelloAi.vue';
import SceltaArchivioPopup from './components/common/SceltaArchivioPopup.vue';

// Lo scroll sta sul contenuto, non sulla finestra: a ogni navigazione si riparte dall'alto.
const route = useRoute();
const contenuto = ref(null);
watch(() => route.fullPath, () => contenuto.value?.scrollTo(0, 0));

collegaRouter(useRouter());
// Un solo argomento: `gestisciTasto` ha un secondo parametro che serve ai test.
const alTasto = (e) => gestisciTasto(e);
onMounted(() => window.addEventListener('keydown', alTasto, true));
onBeforeUnmount(() => window.removeEventListener('keydown', alTasto, true));
</script>

<template>
  <div class="app-shell">
    <AppSidebar />
    <div ref="contenuto" class="contenuto">
      <div class="main">
        <router-view />
      </div>
    </div>
    <SceltaArchivioPopup />
    <TerminiModal />
    <PrimaConfigurazione />
    <ConfermaPopup />
    <RicercaGlobale />
    <PannelloAi />
  </div>
</template>

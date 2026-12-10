<script setup>
// Barra di navigazione laterale fissa: unico punto di accesso alle 3 schermate dell'app.
import { ref, watch, onMounted } from 'vue';
import { useRoute, useRouter } from 'vue-router';
import { soloFatture, aggiornaGestioniClienti } from '../../composables/useClienteAttivo.js';
import { capacita } from '../../composables/useCapacita.js';
import { api, updateApi } from '../../services/api.js';
import { PASSI_IMPOSTAZIONI, indicePasso } from '../../wizardImpostazioniPassi.js';
import { iconaMenu } from './iconeMenu.js';
import { daFare, caricaDaFare } from '../../composables/useDaFare.js';
import { apriRicerca, eMac } from '../../composables/useRicerca.js';
import { SEZIONI } from '../../composables/useScorciatoie.js';
import { apriPannelloAi } from '../../composables/usePannelloAi.js';
import { PASSO_BACKUP } from '../../wizardImportaStoricoPassi.js';
const passoImporta = () => Number(route.query.passo) || 0;
const passoImpostazioni = () => indicePasso(route.query.passo);
const scorciatoiaRicerca = eMac ? '⌘K' : 'Ctrl+K';
// Suggerimento sul link: solo dove le scorciatoie di sezione sono attive (browser desktop).
const conTasto = (nome, percorso) => (capacita.piattaforma === 'desktop' ? `${nome} (${eMac ? '⌥' : 'Alt+'}${SEZIONI.indexOf(percorso) + 1})` : undefined);

const route = useRoute();
const router = useRouter();
const compresso = ref(localStorage.getItem('menuCompresso') === '1');
function toggleMenu() {
  sopra.value = false;
  compresso.value = !compresso.value;
  localStorage.setItem('menuCompresso', compresso.value ? '1' : '0');
}
// Menu compresso: al passaggio del mouse si espande sopra il contenuto (senza spostarlo) e si ricomprime all'uscita.
// Solo con puntatore che supporta l'hover; il clic sull'icona resta il comando manuale persistente.
const sopra = ref(false);
const conHover = matchMedia('(hover: hover)').matches;
let ritardo = null;
let suPulsante = false; // sull'icona expand/collapse il menu non si apre: lì il comando è il clic
function entra() {
  if (!conHover || !compresso.value || suPulsante) return;
  clearTimeout(ritardo);
  ritardo = setTimeout(() => { sopra.value = true; }, 600);
}
function esci() { clearTimeout(ritardo); sopra.value = false; }
function entraPulsante() { suPulsante = true; clearTimeout(ritardo); }
function esciPulsante() { suPulsante = false; entra(); }
const nomeFornitore = ref('');
const versioneApp = ref('');
onMounted(async () => {
  const config = await api.getConfig().catch(() => null);
  aggiornaGestioniClienti(config?.clienti);
  caricaDaFare();
  if (config?.fornitore?.denominazione) nomeFornitore.value = config.fornitore.denominazione;
  if (document.documentElement.dataset.shell) return;
  const stato = await updateApi.stato().catch(() => null);
  versioneApp.value = stato?.versioneLocale || '';
});

// Cliente "solo fatture" selezionato: niente Timesheet, eventuale pagina aperta ripiega su Fattura.
// Il contatore «Da fare» si aggiorna a ogni cambio pagina al più ogni 30 secondi; la dashboard lo rilegge sempre (card montata).
watch(() => route.path, (percorso) => { if (percorso !== '/dashboard') caricaDaFare(); });
watch([soloFatture, () => route.path], ([sf, path]) => { if (sf && path === '/timesheet') router.replace('/fattura'); });

// Senza una scelta salvata vale il tema di sistema: l'icona deve rispecchiare quello visibile.
const temaScelto = document.documentElement.getAttribute('data-theme');
const isDark = ref(temaScelto ? temaScelto === 'dark' : matchMedia('(prefers-color-scheme: dark)').matches);
function toggleTheme() {
  isDark.value = !isDark.value;
  const theme = isDark.value ? 'dark' : 'light';
  document.documentElement.setAttribute('data-theme', theme);
  localStorage.setItem('theme', theme);
}
</script>

<template>
  <aside class="sidebar" :class="{ compresso: compresso && !sopra, sovrapposta: compresso && sopra }" @mouseenter="entra" @mouseleave="esci">
    <div class="brand-riga">
      <div class="brand">{{ capacita.nomeApp }}<small>{{ nomeFornitore ? nomeFornitore + ' · ' : '' }}Regime forfettario</small></div>
      <button type="button" class="menu-toggle" @click="toggleMenu" @mouseenter="entraPulsante" @mouseleave="esciPulsante" :title="compresso ? 'Espandi menu' : 'Comprimi menu'" :aria-label="compresso ? 'Espandi menu' : 'Comprimi menu'"><svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="3" y="4" width="18" height="16" rx="2"/><path d="M9 4v16"/><path :d="compresso ? 'm14 9 3 3-3 3' : 'm17 9-3 3 3 3'"/></svg></button>
    </div>
    <nav class="nav">
      <button type="button" class="nav-cerca" :title="`Cerca (${scorciatoiaRicerca})`" aria-label="Cerca" @click="apriRicerca"><svg class="nav-ico" viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="11" cy="11" r="7"/><line x1="21" y1="21" x2="16.65" y2="16.65"/></svg><span class="nav-txt">Cerca</span><kbd class="nav-tasto nav-txt">{{ scorciatoiaRicerca }}</kbd></button>
      <button id="apri-assistente-ai" type="button" class="nav-cerca" title="Assistente AI" aria-label="Apri l'assistente AI" @click="apriPannelloAi"><svg class="nav-ico" viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" v-html="iconaMenu('AI')"></svg><span class="nav-txt">Assistente AI</span></button>
      <div class="nav-sezione" role="group" aria-labelledby="nav-g-lavoro">
      <div class="nav-gruppo" id="nav-g-lavoro">Lavoro del mese</div>
      <router-link to="/dashboard" :title="conTasto('Dashboard forfettario', '/dashboard')"><svg class="nav-ico" viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" v-html="iconaMenu('Dashboard')"></svg><span class="nav-txt">Dashboard forfettario</span><span v-if="daFare.totale" class="nav-badge" :title="`${daFare.totale} cose da fare`" :aria-label="`${daFare.totale} cose da fare`">{{ daFare.totale }}</span></router-link>
      <router-link v-if="!soloFatture" to="/timesheet" :title="conTasto('Timesheet mensile', '/timesheet')"><svg class="nav-ico" viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" v-html="iconaMenu('Timesheet')"></svg><span class="nav-txt">Timesheet mensile</span></router-link>
      <router-link to="/fattura" :title="conTasto('Fatture', '/fattura')"><svg class="nav-ico" viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" v-html="iconaMenu('Fattura')"></svg><span class="nav-txt">Fatture</span></router-link>
      <router-link to="/clienti" :title="conTasto('Clienti', '/clienti')"><svg class="nav-ico" viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" v-html="iconaMenu('Clienti')"></svg><span class="nav-txt">Clienti</span></router-link>
      </div>
      <div class="nav-sezione" role="group" aria-labelledby="nav-g-fisco">
      <div class="nav-gruppo" id="nav-g-fisco">Fisco</div>
      <router-link to="/versamenti-f24" :title="conTasto('F24', '/versamenti-f24')"><svg class="nav-ico" viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" v-html="iconaMenu('F24')"></svg><span class="nav-txt">F24</span></router-link>
      <router-link to="/bitcoin"><svg class="nav-ico" viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" v-html="iconaMenu('Bitcoin')"></svg><span class="nav-txt">Bitcoin</span></router-link>
      <router-link to="/pec-cronologia"><svg class="nav-ico" viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" v-html="iconaMenu('PEC')"></svg><span class="nav-txt">Cronologia PEC</span></router-link>
      </div>
      <div class="nav-sezione" role="group" aria-labelledby="nav-g-sistema">
      <div class="nav-gruppo" id="nav-g-sistema">Sistema</div>
      <router-link to="/impostazioni" :title="conTasto('Impostazioni', '/impostazioni')" :class="{ 'router-link-active': route.path.startsWith('/impostazioni') || route.path === '/importa-storico' }"><svg class="nav-ico" viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" v-html="iconaMenu('Impostazioni')"></svg><span class="nav-txt">Impostazioni</span><svg class="accordion-caret" :class="{ open: route.path.startsWith('/impostazioni') || route.path === '/importa-storico' }" viewBox="0 0 24 24" width="14" height="14" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round"><polyline points="9 6 15 12 9 18"/></svg></router-link>
      <div v-if="route.path.startsWith('/impostazioni') || route.path === '/importa-storico'" class="nav-sub">
        <template v-for="(passo, i) in PASSI_IMPOSTAZIONI" :key="passo">
          <router-link
            :to="{ path: '/impostazioni', query: { passo: i } }"
            active-class="" exact-active-class=""
            :class="{ 'router-link-active': route.path === '/impostazioni' && passoImpostazioni() === i }"
          ><svg class="nav-ico" viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" v-html="iconaMenu(passo)"></svg><span class="nav-txt">{{ passo }}</span></router-link>
          <template v-if="passo === 'Percorso dati'">
            <router-link
              :to="{ path: '/importa-storico', query: { passo: 0 } }"
              active-class="" exact-active-class=""
              :class="{ 'router-link-active': route.path === '/importa-storico' && passoImporta() < PASSO_BACKUP }"
            ><svg class="nav-ico" viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" v-html="iconaMenu('Importa storico')"></svg><span class="nav-txt">Importa dati</span></router-link>
            <router-link
              :to="{ path: '/importa-storico', query: { passo: PASSO_BACKUP } }"
              active-class="" exact-active-class=""
              :class="{ 'router-link-active': route.path === '/importa-storico' && passoImporta() >= PASSO_BACKUP }"
            ><svg class="nav-ico" viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" v-html="iconaMenu('Backup Automatico')"></svg><span class="nav-txt">Backup e ripristino</span></router-link>
          </template>
        </template>
      </div>
      </div>
    </nav>
    <div class="side-foot">
      <span>{{ nomeFornitore }}</span>
      <button type="button" class="theme-toggle" @click="toggleTheme" :title="isDark ? 'Tema chiaro' : 'Tema scuro'" :aria-label="isDark ? 'Tema chiaro' : 'Tema scuro'">
        {{ isDark ? '☀️' : '🌙' }}
      </button>
    </div>
    <div class="side-foot-links">
      <router-link to="/privacy" class="privacy-link">Privacy</router-link>
      <span v-if="versioneApp || capacita.versione" class="app-version">{{ versioneApp || capacita.versione }}</span>
    </div>
  </aside>
</template>

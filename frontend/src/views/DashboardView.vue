<script setup>
import { annoSelezionato } from '../composables/useAnnoSelezionato.js';
import { registro } from '../registroEstensioni.js';
import { etichettaFonteScadenze } from '../composables/fonteScadenze.js';
import SelectField from '../components/common/SelectField.vue';
import DateField from '../components/common/DateField.vue';
// Dashboard regime forfettario: compenso cumulato annuo vs soglia, previsione imposta,
// grafico a torta stile Flat-Tax (netto / imposta / margine residuo alla soglia).
import { ref, computed, onMounted, onUnmounted, watch, useId } from 'vue';
import { useRouter } from 'vue-router';
import DonutChart from '../components/DonutChart.vue';
import BarChart from '../components/BarChart.vue';
import UpdateModal from '../components/UpdateModal.vue';
import NotaInfo from '../components/common/NotaInfo.vue';
import DaFareCard from '../components/DaFareCard.vue';
import PerIniziareCard from '../components/PerIniziareCard.vue';
import { api, updateApi } from '../services/api.js';
import { useUpdateCheck } from '../composables/useUpdateCheck.js';
import { useTouch } from '../composables/useTouch.js';
import { capacita } from '../composables/useCapacita.js';
import { MESI_BREVI, formattaEuro } from '../composables/useFormati.js';
import * as calcoli from '../composables/useCalcoliDashboard.js';

const anni = Array.from({ length: 6 }, (_, i) => new Date().getFullYear() - i);
const dashboard = ref(null);
const errore = ref('');

const { stato: statoAggiornamento } = useUpdateCheck();
const mostraPopupAggiornamento = ref(false);
const aggiornamentoInCorso = ref(false);

async function eseguiAggiornamento() {
  aggiornamentoInCorso.value = true;
  try {
    await updateApi.esegui();
    // Il backend termina a fine script: polling finché non torna a rispondere, poi reload.
    const attendiRipristino = setInterval(async () => {
      const ok = await fetch('/api/update/stato').then(r => r.ok).catch(() => false);
      if (ok) { clearInterval(attendiRipristino); window.location.reload(); }
    }, 3000);
  } catch (err) {
    aggiornamentoInCorso.value = false;
    errore.value = `Aggiornamento non riuscito: ${err.message}`;
  }
}

const fattureAperte = ref([]);
const scadenzeFiscali = ref([]);
const scadenzeCaricate = ref(false); // senza risposta non si può dire «nessuna scadenza»
const fonteScadenzeFiscali = ref('base');
const etichettaFonte = computed(() => etichettaFonteScadenze(fonteScadenzeFiscali.value));
const statoRegoleFiscali = ref(null);
const accantonamento = ref(null);
async function carica() {
  errore.value = '';
  try {
    dashboard.value = await api.dashboardForfettario(annoSelezionato.value);
  } catch (err) {
    errore.value = err.message;
  }
}

async function caricaFattureAperte() {
  fattureAperte.value = await api.fattureAperte().catch(() => []);
}

const salvandoIncasso = ref(null);
const importiIncasso = ref({});
async function salvaDataIncasso(f, dataPagamento, importo) {
  if (!dataPagamento || !importo) return;
  salvandoIncasso.value = `${f.anno}-${f.mese}-${f.clienteId}`;
  try {
    await api.confermaPagamentoFattura(f.anno, f.mese, f.clienteId, dataPagamento, importo);
    await caricaFattureAperte();
    await carica();
    caricaAccantonamento();
  } catch (err) {
    errore.value = err.message;
  } finally {
    salvandoIncasso.value = null;
  }
}

async function caricaScadenzeFiscali() {
  const risposta = await api.scadenzeFiscali().catch(() => null);
  scadenzeCaricate.value = Boolean(risposta);
  scadenzeFiscali.value = risposta?.scadenze ?? [];
  fonteScadenzeFiscali.value = risposta?.fonte ?? 'base';
}

async function caricaStatoRegole() {
  statoRegoleFiscali.value = await api.statoRegoleFiscali().catch(() => null);
}

async function caricaAccantonamento() {
  accantonamento.value = await api.accantonamento(annoSelezionato.value).catch(() => null);
}

function quotaIncasso(importo) {
  return calcoli.quotaIncasso(importo, accantonamento.value?.quotaPct);
}

const barrePianoCassa = computed(() => calcoli.barrePianoCassa(accantonamento.value?.piano));

onMounted(() => {
  carica();
  caricaFattureAperte();
  caricaScadenzeFiscali();
  caricaStatoRegole();
  caricaAccantonamento();
});
watch(annoSelezionato, () => { carica(); caricaAccantonamento(); });

const barreRicaviMensili = computed(() => calcoli.barreRicaviMensili(dashboard.value?.ricaviMensili));

function formattaData(valore) {
  return new Date(valore).toLocaleDateString('it-IT');
}

function formattaGiorno(valoreIso) {
  return Number(valoreIso.slice(8, 10));
}

function formattaMeseBreve(valoreIso) {
  return MESI_BREVI[Number(valoreIso.slice(5, 7)) - 1];
}

function scadenzaPassata(valoreIso) {
  return valoreIso < oggiIso;
}

const scadenzeOrdinate = computed(() => [...scadenzeFiscali.value].sort((a, b) => b.data.localeCompare(a.data)));

const prossimaScadenzaData = computed(() => {
  const future = scadenzeFiscali.value.map((s) => s.data).filter((d) => d >= oggiIso);
  return future.length ? future.reduce((min, d) => (d < min ? d : min)) : null;
});

const oggiIso = new Date().toISOString().slice(0, 10);
function fatturaScaduta(f) {
  return Boolean(f.dataScadenzaPagamento) && f.dataScadenzaPagamento < oggiIso;
}

// Composizione del compenso: ricavi/reddito fiscale/imposta, proporzionati tra loro.
const fetteComposizione = computed(() => (dashboard.value ? calcoli.fetteComposizione(dashboard.value) : []));

// Soglia forfettario: quota di fatturato già raggiunta vs margine residuo agli 85.000€.
const fetteSoglia = computed(() => {
  const d = dashboard.value;
  return d ? calcoli.fetteSoglia(d.sogliaAnnua, d.ricaviCumulati, d.superamentoSoglia, 'Ricavi cumulati') : [];
});

// Soglia per cassa: come fetteSoglia ma sui ricavi effettivamente incassati nell'anno
// (dataPagamento), non su quelli emessi — è il calcolo rilevante ai fini fiscali reali.
const fetteSogliaCassa = computed(() => {
  const d = dashboard.value;
  return d ? calcoli.fetteSoglia(d.sogliaAnnua, d.cassa.ricaviCumulati, d.cassa.superamentoSoglia, 'Incassato') : [];
});

function esportaCommercialista() {
  window.open(api.urlExportCommercialista(annoSelezionato.value), '_blank');
}

// Card riordinabili via drag & drop nativo (HTML5) + CSS order. Persistenza per-browser,
// non è un dato di dominio: nessuna sincronizzazione col backend.
const ORDINE_DEFAULT = ['da-fare', 'fatture-da-incassare', 'soglia-cassa', 'accantonamento', 'scadenze-fiscali', 'composizione', 'andamento', 'soglia-competenza'];
const CHIAVE_ORDINE = 'dashboardOrdineCard';
function caricaOrdineSalvato(chiave, ordineDefault) {
  try {
    // L'ordine salvato vale solo se l'ordine predefinito non è cambiato da allora: altrimenti un riordino della dashboard non arriva a chi ha già salvato.
    if (localStorage.getItem(`${chiave}Base`) !== ordineDefault.join()) return [...ordineDefault];
    const salvato = JSON.parse(localStorage.getItem(chiave));
    if (!Array.isArray(salvato)) return [...ordineDefault];
    // Tieni solo id noti, poi aggiungi in coda quelli mancanti (card nuove non spariscono).
    const noti = salvato.filter((id) => ordineDefault.includes(id));
    const mancanti = ordineDefault.filter((id) => !noti.includes(id));
    return [...noti, ...mancanti];
  } catch {
    return [...ordineDefault];
  }
}

const router = useRouter();
function vaiARegole() { router.push({ path: '/impostazioni', query: { passo: 'Regole fiscali' } }); }

const ordineCard = ref(caricaOrdineSalvato(CHIAVE_ORDINE, ORDINE_DEFAULT));
const trascinata = ref(null);

function salvaOrdine() {
  try {
    localStorage.setItem(CHIAVE_ORDINE, JSON.stringify(ordineCard.value));
    localStorage.setItem(`${CHIAVE_ORDINE}Base`, ORDINE_DEFAULT.join());
  } catch {
    // storage non disponibile (privato/pieno): ordine resta solo in memoria per questa sessione.
  }
}

function ordinePer(id) {
  return ordineCard.value.indexOf(id);
}

function dragStart(id) {
  trascinata.value = id;
}

function drop(idTarget) {
  if (!trascinata.value || trascinata.value === idTarget) return;
  const lista = [...ordineCard.value];
  const daIndex = lista.indexOf(trascinata.value);
  const aIndex = lista.indexOf(idTarget);
  if (daIndex === -1 || aIndex === -1) return;
  lista.splice(daIndex, 1);
  lista.splice(aIndex, 0, trascinata.value);
  ordineCard.value = lista;
  trascinata.value = null;
  salvaOrdine();
}

function spostaConTastiera(id, delta) {
  const lista = [...ordineCard.value];
  const daIndex = lista.indexOf(id);
  const aIndex = daIndex + delta;
  if (aIndex < 0 || aIndex >= lista.length) return;
  lista.splice(daIndex, 1);
  lista.splice(aIndex, 0, id);
  ordineCard.value = lista;
  salvaOrdine();
}

// Al tocco il drag non c'è: popup con ▲▼ che riusa spostaConTastiera (salva già l'ordine).
const { isTouch } = useTouch();
const mostraRiordino = ref(false);
const idGraficoCompetenza = useId();
const mostraDettaglioCompetenza = ref(false); // la soglia per competenza è un dettaglio: quella che conta per il regime è per cassa
const TITOLI_CARD = {
  'da-fare': 'Da fare',
  'soglia-cassa': 'Soglia forfettario (cassa)', accantonamento: 'Da accantonare', 'soglia-competenza': 'Soglia forfettario (competenza)',
  composizione: 'Composizione compenso', andamento: 'Andamento mensile ricavi', 'fatture-da-incassare': 'Fatture da incassare',
  'scadenze-fiscali': 'Scadenze fiscali',
};
const cardRiordinabili = computed(() => ordineCard.value.filter((id) => (id !== 'accantonamento' || accantonamento.value) && !(id === 'da-fare' && capacita.avvisiInTesta)));
const chiudiRiordinoConEsc = (e) => { if (e.key === 'Escape') mostraRiordino.value = false; };
onMounted(() => window.addEventListener('keydown', chiudiRiordinoConEsc));
onUnmounted(() => window.removeEventListener('keydown', chiudiRiordinoConEsc));
// ▲▼ si muovono fra le card visibili: salta quelle non montate.
function spostaVisibile(id, delta) {
  const lista = ordineCard.value;
  const vis = cardRiordinabili.value;
  const vicino = vis[vis.indexOf(id) + delta];
  if (vicino) spostaConTastiera(id, lista.indexOf(vicino) - lista.indexOf(id));
}

const layoutModificato = computed(() => ordineCard.value.some((id, i) => id !== ORDINE_DEFAULT[i]));

function ripristinaLayout() {
  ordineCard.value = [...ORDINE_DEFAULT];
  salvaOrdine();
}
</script>

<template>
  <div>
    <div class="page-head">
      <div><h1>Dashboard forfettario</h1><p>Compenso cumulato vs soglia, previsione imposta sostitutiva</p></div>
      <div class="page-head-actions">
        <button
          v-if="statoAggiornamento.disponibile" type="button" class="btn btn-blue"
          @click="mostraPopupAggiornamento = true"
        >Aggiornamento disponibile</button>
        <small class="note-legal">Dati di supporto, da verificare prima dell'uso in dichiarazione.</small>
        <button type="button" class="btn btn-blue btn-icona" title="Esporta per commercialista" aria-label="Esporta per commercialista" @click="esportaCommercialista"><svg class="ico-azione" viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M12 4v11M7 10l5 5 5-5M5 19h14"/></svg><span class="lbl-esteso">Esporta per commercialista</span></button>
        <button
          type="button" class="btn btn-ghost btn-icona" aria-label="Ripristina layout" :disabled="!layoutModificato"
          :title="layoutModificato ? '' : 'Layout già di default'"
          @click="ripristinaLayout"
        ><svg class="ico-azione" viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M4 12a8 8 0 1 0 3-6.2M4 4v5h5"/></svg><span class="lbl-esteso">Ripristina layout</span></button>
        <button v-if="isTouch" type="button" class="btn btn-ghost btn-icona" aria-label="Riordina" title="Riordina" @click="mostraRiordino = true"><svg class="ico-azione" viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M8 5v14M5 16l3 3 3-3M16 19V5M13 8l3-3 3 3"/></svg><span class="lbl-esteso">Riordina</span></button>
        <SelectField titolo="Anno" descrizione="Anno di riferimento della dashboard" v-model.number="annoSelezionato" class="status">
          <option v-for="a in anni" :key="a" :value="a">{{ a }}</option>
        </SelectField>
      </div>
    </div>

    <p v-if="errore" class="note-legal">Errore: {{ errore }}</p>

    <template v-if="dashboard">
      <!-- Schermo da telefono: le card che dicono cosa fare stanno prima di tutto, anche nell'ordine di lettura. -->
      <template v-if="capacita.avvisiInTesta">
        <PerIniziareCard />
        <div class="card card-in-testa">
          <div class="card-head"><h2>Da fare</h2></div>
          <DaFareCard />
        </div>
      </template>

      <div
        v-if="statoRegoleFiscali?.aggiornamentoDisponibile"
        class="banner-regole"
      >
        Regole fiscali {{ statoRegoleFiscali.annoDisponibile }} disponibili e non ancora confermate.
        <button class="banner-link-btn" @click="vaiARegole">Vai a Regole fiscali</button>
      </div>
      <div v-else-if="statoRegoleFiscali?.annoDisponibile && dashboard.anno > statoRegoleFiscali.annoDisponibile" class="banner-regole">
        Regole {{ dashboard.anno }} non ancora pubblicate: stime con le regole {{ statoRegoleFiscali.annoDisponibile }}.
      </div>
      <div v-if="statoRegoleFiscali?.proposte > 0" class="banner-regole">
        Proposta di aggiornamento normativo da verificare.
        <button class="banner-link-btn" @click="vaiARegole">Vai a Regole fiscali</button>
      </div>
      <div v-else-if="statoRegoleFiscali?.fonteCambiate > 0" class="banner-regole">
        Rilevata una modifica in una fonte normativa ufficiale.
        <button class="banner-link-btn" @click="vaiARegole">Vai a Regole fiscali</button>
      </div>

      <div class="summary-row">
        <div class="stat"><div class="label">Ricavi cumulati</div><div class="value">{{ formattaEuro(dashboard.ricaviCumulati) }}</div></div>
        <div class="stat"><div class="label">Reddito imponibile</div><div class="value">{{ formattaEuro(dashboard.redditoImponibile) }}</div></div>
        <div class="stat accent"><div class="label">Proiezione fine anno</div><div class="value">{{ formattaEuro(dashboard.ricaviProiettati) }}</div></div>
      </div>

      <div class="stat-gruppo-stima">
        <div class="stat-gruppo-riga">
          <div class="stat" :class="dashboard.superamentoSoglia ? 'warn' : 'ok'">
            <div class="label">Imposta stimata ({{ dashboard.aliquota }}%)</div>
            <div class="value">{{ formattaEuro(dashboard.impostaStimata) }}</div>
          </div>
          <div class="stat">
            <div class="label">Acconto {{ dashboard.anno + 1 }} suggerito</div>
            <div class="value">{{ formattaEuro(dashboard.accontoStimato) }}</div>
          </div>
        </div>
        <NotaInfo titolo="Come sono calcolate le stime">Stime, metodo storico (100% dell'imposta per cassa, incassi proiettati a fine anno, al netto dei contributi INPS versati) — verificare sempre con il commercialista.</NotaInfo>
      </div>

      <PerIniziareCard v-if="!capacita.avvisiInTesta" />

      <div class="card riga-sintesi">
        <span>F24 · {{ prossimaScadenzaData ? `prossima scadenza ${formattaData(prossimaScadenzaData)}` : scadenzeCaricate ? 'nessuna scadenza in arrivo' : 'scadenze non disponibili' }}</span>
        <router-link to="/versamenti-f24" class="btn btn-ok btn-riga" aria-label="Apri F24">Apri</router-link>
      </div>
      <div class="card riga-sintesi">
        <span>Bitcoin · {{ dashboard.cassa.btc.rate > 0 ? `${formattaEuro(dashboard.cassa.btc.eur)} incassati nel ${dashboard.anno}` : 'Nessun incasso BTC' }}</span>
        <router-link to="/bitcoin" class="btn btn-ok btn-riga" aria-label="Apri Bitcoin">Apri</router-link>
      </div>

      <div class="griglia-card">
        <div class="card" :style="{ order: ordinePer('soglia-cassa') }">
          <div
            class="card-head" draggable="true" tabindex="0" aria-label="Sposta card"
            @dragstart="dragStart('soglia-cassa')" @dragover.prevent @drop="drop('soglia-cassa')"
            @keydown.alt.up.prevent="spostaConTastiera('soglia-cassa', -1)" @keydown.alt.down.prevent="spostaConTastiera('soglia-cassa', 1)"
          >
            <span class="card-head-titolo"><span class="maniglia-card">⋮⋮</span><h2>Soglia forfettario (cassa)</h2></span>
            <span class="badge-fonte" title="Fatturato/imposta calcolati sulla data di incasso, non di emissione: è il criterio che vale davvero per il regime forfettario">fa fede per le tasse</span>
          </div>
          <div class="card-body">
            <DonutChart :fette="fetteSogliaCassa" :centro-valore="`${dashboard.cassa.percentualeSoglia}%`" centro-label="soglia" />
            <div class="mini-stat-row">
              <div class="mini-stat"><span class="mini-stat-label">Incassato</span><span class="mini-stat-value">{{ formattaEuro(dashboard.cassa.ricaviCumulati) }}</span></div>
              <div class="mini-stat"><span class="mini-stat-label">Imposta stimata</span><span class="mini-stat-value">{{ formattaEuro(dashboard.cassa.impostaStimata) }}</span></div>
            </div>
            <p v-if="dashboard.cassa.statoSoglia === 'uscitaImmediata'" class="avviso-riga avviso-warn">⚠️ Soglia 100.000 € superata — se incassato nell'anno, il regime forfettario cessa immediatamente e l'IVA è dovuta già da questa fattura. Verificare subito con il commercialista.</p>
            <p v-else-if="dashboard.cassa.superamentoSoglia || dashboard.cassa.statoSoglia === 'uscitaAnnoSuccessivo'" class="avviso-riga avviso-warn">Soglia già superata (per cassa) — uscita dal regime l'anno prossimo.</p>
            <p v-if="dashboard.cassa.fattureACavalloAnno.length" class="avviso-riga avviso-warn">
              {{ dashboard.cassa.fattureACavalloAnno.length }} fattura/e a cavallo d'anno — emesse in un anno, incassate in un altro.
            </p>
            <p v-if="dashboard.cassa.nonIncassateEmesseAnno.length" class="avviso-riga avviso-info">
              {{ dashboard.cassa.nonIncassateEmesseAnno.length }} fattura/e {{ dashboard.anno }} non ancora incassate — se incassate dopo il 31/12 pesano sulla soglia {{ dashboard.anno + 1 }}.
            </p>
            <NotaInfo titolo="Perché la cassa">
              Il regime forfettario applica il principio di cassa: fatturato e imposta rilevanti ai fini fiscali sono quelli di questa card, non quelli per competenza — verificare sempre con il commercialista.
            </NotaInfo>
          </div>
        </div>

        <div class="card" v-if="accantonamento" :style="{ order: ordinePer('accantonamento') }">
          <div
            class="card-head" draggable="true" tabindex="0" aria-label="Sposta card"
            @dragstart="dragStart('accantonamento')" @dragover.prevent @drop="drop('accantonamento')"
            @keydown.alt.up.prevent="spostaConTastiera('accantonamento', -1)" @keydown.alt.down.prevent="spostaConTastiera('accantonamento', 1)"
          >
            <span class="card-head-titolo"><span class="maniglia-card">⋮⋮</span><h2>Da accantonare</h2></span>
          </div>
          <div class="card-body">
            <div class="mini-stat-row">
              <div class="mini-stat"><span class="mini-stat-label">Quota per ogni incasso</span><span class="mini-stat-value">{{ accantonamento.quotaPct }}%</span></div>
              <div class="mini-stat"><span class="mini-stat-label">Accantonato {{ accantonamento.anno }}</span><span class="mini-stat-value">{{ formattaEuro(accantonamento.accantonato) }}</span></div>
            </div>
            <p v-if="!accantonamento.inpsConfigurata" class="avviso-riga avviso-info">Gestione previdenziale non configurata: la quota include solo l'imposta sostitutiva.</p>
            <template v-if="barrePianoCassa.length">
              <p class="note-legal">Cassa residua dopo ogni scadenza F24 dell'anno successivo, partendo da quanto accantonato.</p>
              <BarChart :barre="barrePianoCassa" larghezza-etichetta="64px" />
              <p v-if="accantonamento.piano.some((p) => p.scoperto)" class="avviso-riga avviso-warn">Scoperto: l'accantonato non copre le uscite F24. Le scadenze includono gli acconti dell'anno successivo, che si coprono con gli incassi di quell'anno.</p>
            </template>
            <p class="note-legal" style="margin-top:12px">Stima prudente: imposta e INPS sul reddito forfettario degli incassi, senza la deduzione dei contributi (arriva un anno dopo). Gli acconti non sono nella quota.</p>
          </div>
        </div>
        <div class="card" :style="{ order: ordinePer('soglia-competenza') }">
          <div
            class="card-head" draggable="true" tabindex="0" aria-label="Sposta card"
            @dragstart="dragStart('soglia-competenza')" @dragover.prevent @drop="drop('soglia-competenza')"
            @keydown.alt.up.prevent="spostaConTastiera('soglia-competenza', -1)" @keydown.alt.down.prevent="spostaConTastiera('soglia-competenza', 1)"
          >
            <span class="card-head-titolo"><span class="maniglia-card">⋮⋮</span><h2>Soglia forfettario (competenza)</h2></span>
          </div>
          <div class="card-body">
            <button type="button" class="btn btn-blue" :aria-controls="idGraficoCompetenza" :aria-expanded="mostraDettaglioCompetenza" @click="mostraDettaglioCompetenza = !mostraDettaglioCompetenza">{{ mostraDettaglioCompetenza ? 'Nascondi dettaglio' : 'Mostra dettaglio' }}</button>
            <div :id="idGraficoCompetenza"><DonutChart v-if="mostraDettaglioCompetenza" :fette="fetteSoglia" :centro-valore="`${dashboard.percentualeSoglia}%`" centro-label="soglia" /></div>
            <p class="note-legal" style="margin-top:20px">
              Soglia annua: {{ formattaEuro(dashboard.sogliaAnnua) }} · proiezione fine anno: {{ formattaEuro(dashboard.ricaviProiettati) }} ({{ dashboard.percentualeSogliaProiettata }}%).
              <span v-if="dashboard.statoSoglia === 'uscitaImmediata'" style="color:var(--warn);font-weight:600"> Soglia 100.000 € superata — regime cessa immediatamente!</span>
              <span v-else-if="dashboard.superamentoSoglia" style="color:var(--warn);font-weight:600"> Soglia già superata — uscita dal regime l'anno prossimo.</span>
              <span v-else-if="dashboard.superamentoSogliaProiettato" style="color:var(--warn);font-weight:600"> Proiezione fine anno oltre soglia.</span>
            </p>
          </div>
        </div>

        <div class="card" :style="{ order: ordinePer('composizione') }">
          <div
            class="card-head" draggable="true" tabindex="0" aria-label="Sposta card"
            @dragstart="dragStart('composizione')" @dragover.prevent @drop="drop('composizione')"
            @keydown.alt.up.prevent="spostaConTastiera('composizione', -1)" @keydown.alt.down.prevent="spostaConTastiera('composizione', 1)"
          >
            <span class="card-head-titolo"><span class="maniglia-card">⋮⋮</span><h2>Composizione compenso</h2></span>
          </div>
          <div class="card-body">
            <DonutChart :fette="fetteComposizione" />
            <p class="note-legal" style="margin-top:20px">
              Settore coefficiente {{ dashboard.coefficenteRedditivita }}% · aliquota {{ dashboard.aliquota }}% ·
              {{ dashboard.mesiFatturati }} mesi fatturati nel {{ dashboard.anno }}.
            </p>
            <p v-if="dashboard.altreAttivitaCoefficienteDiverso" class="avviso-riga avviso-warn">
              Hai altre attività con coefficiente diverso: l'app applica a tutti i ricavi un solo coefficiente, quindi reddito e imposta stimati non tengono conto delle altre attività.
            </p>
          </div>
        </div>

        <div class="card card-intera" :style="{ order: ordinePer('andamento') }">
          <div
            class="card-head" draggable="true" tabindex="0" aria-label="Sposta card"
            @dragstart="dragStart('andamento')" @dragover.prevent @drop="drop('andamento')"
            @keydown.alt.up.prevent="spostaConTastiera('andamento', -1)" @keydown.alt.down.prevent="spostaConTastiera('andamento', 1)"
          >
            <span class="card-head-titolo"><span class="maniglia-card">⋮⋮</span><h2>Andamento mensile ricavi</h2></span>
          </div>
          <div class="card-body">
            <BarChart :barre="barreRicaviMensili" />
          </div>
        </div>

        <div v-if="!capacita.avvisiInTesta" class="card" :style="{ order: ordinePer('da-fare') }">
          <div
            class="card-head" draggable="true" tabindex="0" aria-label="Sposta card"
            @dragstart="dragStart('da-fare')" @dragover.prevent @drop="drop('da-fare')"
            @keydown.alt.up.prevent="spostaConTastiera('da-fare', -1)" @keydown.alt.down.prevent="spostaConTastiera('da-fare', 1)"
          >
            <span class="card-head-titolo"><span class="maniglia-card">⋮⋮</span><h2>Da fare</h2></span>
          </div>
          <DaFareCard />
        </div>

        <div class="card" :style="{ display: 'flex', flexDirection: 'column', order: ordinePer('fatture-da-incassare') }">
          <div
            class="card-head" style="display:flex;justify-content:space-between;align-items:center" draggable="true" tabindex="0" aria-label="Sposta card"
            @dragstart="dragStart('fatture-da-incassare')" @dragover.prevent @drop="drop('fatture-da-incassare')"
            @keydown.alt.up.prevent="spostaConTastiera('fatture-da-incassare', -1)" @keydown.alt.down.prevent="spostaConTastiera('fatture-da-incassare', 1)"
          >
            <span class="card-head-titolo"><span class="maniglia-card">⋮⋮</span><h2>Fatture da incassare</h2></span>
            <router-link to="/importa-storico?passo=2&da=1" class="btn btn-ok azione-testata">Importa CSV pagamenti</router-link>
          </div>
          <div class="card-body" style="display:flex;flex-direction:column;flex:1">
            <component :is="registro.fattureSolleciti" v-if="registro.fattureSolleciti" :fatture="fattureAperte" />
            <p v-if="!fattureAperte.length" class="note-legal">Nessuna fattura in attesa di incasso.</p>
            <table v-else class="data-table tabella-incasso lista-scroll">
              <thead>
                <tr><th>Fattura</th><th>Importo da incassare</th><th>Data incasso</th></tr>
              </thead>
              <tbody>
                <tr v-for="f in fattureAperte" :key="`${f.anno}-${f.mese}-${f.clienteId}-${f.numero}`">
                  <td>
                    <span class="riga-fattura-aperta">
                      <span>
                        Fattura {{ f.numero }}
                        <span class="dot-scaduta" :class="{ visibile: fatturaScaduta(f) }" :title="fatturaScaduta(f) ? `Scaduta il ${formattaData(f.dataScadenzaPagamento)}` : ''"></span>
                      </span>
                      <span v-if="f.stato === 'parziale'" class="badge-parziale">parziale, residuo {{ formattaEuro(f.residuo) }}</span>
                      <span class="scadenza-sotto">emissione {{ formattaData(f.data) }}</span>
                      <span v-if="f.dataScadenzaPagamento" class="scadenza-sotto">scadenza {{ formattaData(f.dataScadenzaPagamento) }}</span>
                    </span>
                  </td>
                  <td>
                    <input
                      type="number" step="0.01" class="input-importo-incasso" title="Importo incassato"
                      :value="importiIncasso[`${f.anno}-${f.mese}-${f.clienteId}`] ?? f.residuo"
                      @input="importiIncasso[`${f.anno}-${f.mese}-${f.clienteId}`] = $event.target.value"
                      :disabled="salvandoIncasso === `${f.anno}-${f.mese}-${f.clienteId}`"
                    />
                    <span v-if="accantonamento" class="scadenza-sotto">da accantonare {{ formattaEuro(quotaIncasso(importiIncasso[`${f.anno}-${f.mese}-${f.clienteId}`] ?? f.residuo)) }}</span>
                  </td>
                  <td>
                    <DateField
                      class="input-incasso" :titolo="`Data incasso fattura ${f.numero}`" descrizione="Segna la fattura come incassata nel giorno scelto"
                      :disabled="salvandoIncasso === `${f.anno}-${f.mese}-${f.clienteId}`"
                      @change="salvaDataIncasso(f, $event, Number(importiIncasso[`${f.anno}-${f.mese}-${f.clienteId}`] ?? f.residuo))"
                    />
                  </td>
                </tr>
              </tbody>
            </table>
            <router-link to="/importa-storico?passo=2&da=1" class="btn btn-ok azione-piede">Importa CSV pagamenti</router-link>
            <p class="nota-piede">Incasso rilevato da import CSV home banking (Importa storico → Pagamenti fatture), o inserito a mano qui sopra. L'importo è precompilato col residuo: confermalo così com'è per un incasso totale, oppure modificalo per registrare un acconto — la fattura resta "da incassare" finché il residuo non arriva a zero.</p>
          </div>
        </div>

        <div class="card" :style="{ display: 'flex', flexDirection: 'column', order: ordinePer('scadenze-fiscali') }">
          <div
            class="card-head" draggable="true" tabindex="0" aria-label="Sposta card"
            @dragstart="dragStart('scadenze-fiscali')" @dragover.prevent @drop="drop('scadenze-fiscali')"
            @keydown.alt.up.prevent="spostaConTastiera('scadenze-fiscali', -1)" @keydown.alt.down.prevent="spostaConTastiera('scadenze-fiscali', 1)"
          >
            <span class="card-head-titolo"><span class="maniglia-card">⋮⋮</span><h2>Scadenze fiscali</h2></span>
            <span v-if="etichettaFonte" class="badge-fonte" :title="etichettaFonte.titolo">{{ etichettaFonte.testo }}</span>
          </div>
          <div class="card-body" style="display:flex;flex-direction:column;flex:1">
            <p v-if="!scadenzeFiscali.length" class="note-legal">Nessuna scadenza nota.</p>
            <ul v-else class="lista-scadenze">
              <li
                v-for="s in scadenzeOrdinate" :key="`${s.data}-${s.tipo}`"
                :class="{ passata: scadenzaPassata(s.data), prossima: s.data === prossimaScadenzaData }"
              >
                <div class="data-badge">
                  <span class="data-badge-giorno">{{ formattaGiorno(s.data) }}</span>
                  <span class="data-badge-mese">{{ formattaMeseBreve(s.data) }}</span>
                </div>
                <div class="scadenza-testo">
                  <span class="scadenza-tipo">{{ s.tipo }}<span v-if="s.prorogata" class="badge-fonte" style="margin-left:6px">prorogata</span></span>
                  <span class="scadenza-descrizione">{{ s.descrizione }}</span>
                </div>
                <strong v-if="s.importo != null">{{ formattaEuro(s.importo) }}</strong>
                <span v-if="s.data === prossimaScadenzaData" class="badge-prossima">prossima</span>
              </li>
            </ul>
            <p v-if="fonteScadenzeFiscali === 'base'" class="nota-piede">Date ordinarie standard; eventuali proroghe non ancora verificate (Gemini/Claude non configurati o quota esaurita).</p>
          </div>
        </div>

      </div>

    </template>

    <div v-if="mostraRiordino" class="modal-overlay" @click.self="mostraRiordino = false">
      <div class="modal-box">
        <h2>Riordina card</h2>
        <p class="note-legal">Sposta le card con le frecce.</p>
        <div v-for="(id, i) in cardRiordinabili" :key="id" class="riordino-riga">
          <span>{{ TITOLI_CARD[id] }}</span>
          <button type="button" class="btn btn-ghost" :disabled="i === 0" aria-label="Sposta su" @click="spostaVisibile(id, -1)">▲</button>
          <button type="button" class="btn btn-ghost" :disabled="i === cardRiordinabili.length - 1" aria-label="Sposta giù" @click="spostaVisibile(id, 1)">▼</button>
        </div>
        <div class="modal-actions"><button type="button" class="btn btn-blue" @click="mostraRiordino = false">Chiudi</button></div>
      </div>
    </div>

    <UpdateModal
      v-if="mostraPopupAggiornamento"
      :versione-locale="statoAggiornamento.versioneLocale"
      :versione-remota="statoAggiornamento.versioneRemota"
      :changelog="statoAggiornamento.changelog"
      :in-corso="aggiornamentoInCorso"
      @aggiorna="eseguiAggiornamento"
      @annulla="mostraPopupAggiornamento = false"
    />
  </div>
</template>

<style scoped>
.card-in-testa { margin-bottom: var(--stacco-card); }
.stat-gruppo-stima { background: var(--card); border: 1px solid var(--line); border-radius: 12px; padding: 16px 18px; box-shadow: var(--shadow); margin-bottom: 22px; }
.stat-gruppo-riga { display: flex; gap: 32px; }
.stat-gruppo-riga .stat { background: none; border: none; box-shadow: none; padding: 0; }
.riga-fattura-aperta { display: flex; flex-direction: column; gap: 2px; }
.scadenza-sotto { font-size: .74rem; color: var(--muted); }
.nota-piede { margin-top: auto; padding-top: 10px; font-size: .75rem; color: var(--muted); }
.input-incasso { border: 1px solid var(--line); border-radius: var(--radius-sm); padding: 4px 8px; font-size: .78rem; background: var(--ground); color: var(--ink); font-family: inherit; }
.input-importo-incasso { width: 90px; border: 1px solid var(--line); border-radius: var(--radius-sm); padding: 4px 8px; font-size: .78rem; background: var(--ground); color: var(--ink); font-family: inherit; }
.tabella-incasso td:first-child { white-space: normal; }
.tabella-incasso { width: 100%; }
.tabella-incasso td:nth-child(2) .scadenza-sotto { display: block; margin-top: var(--gap-xs); }
.badge-parziale { align-self: flex-start; font-size: .75rem; font-weight: 600; color: var(--warn); background: var(--warn-bg); border-radius: var(--radius-md); padding: var(--gap-2xs) var(--gap-sm); }

.mini-stat-row { display: flex; gap: 12px; margin-top: 16px; }
.mini-stat { flex: 1; background: var(--ground); border: 1px solid var(--line); border-radius: var(--radius-md); padding: 8px 12px; display: flex; flex-direction: column; gap: 2px; }
.mini-stat-label { font-size: .75rem; color: var(--muted); text-transform: uppercase; letter-spacing: .03em; }
.mini-stat-value { font-size: .92rem; font-weight: 700; color: var(--ink); }
.avviso-riga { margin-top: 8px; font-size: .74rem; padding: 6px 10px; border-radius: var(--radius-sm); }
.avviso-warn { background: var(--warn-bg); color: var(--warn); font-weight: 600; }
.avviso-info { background: var(--ground); border: 1px solid var(--line); color: var(--ink-soft); }

.lista-scadenze { list-style: none; padding: 0; margin: 0; display: flex; flex-direction: column; gap: 10px; }
.lista-scadenze li { display: flex; align-items: center; gap: 14px; padding: 10px 12px; border-radius: 10px; background: var(--ground); border: 1px solid var(--line); transition: border-color .15s; }
.lista-scadenze li:hover { border-color: var(--accent); }
.lista-scadenze li.passata { opacity: .55; }
.lista-scadenze li.prossima { border-color: var(--accent); background: color-mix(in srgb, var(--accent) 8%, var(--ground)); }
.data-badge { flex: none; width: 46px; display: flex; flex-direction: column; align-items: center; justify-content: center; padding: 6px 0; border-radius: 8px; background: var(--card); border: 1px solid var(--line); line-height: 1.1; }
.lista-scadenze li.prossima .data-badge { background: var(--accent); border-color: var(--accent); }
.lista-scadenze li.prossima .data-badge-giorno { color: var(--card); }
.lista-scadenze li.prossima .data-badge-mese { color: var(--card); opacity: .85; }
.data-badge-giorno { font-size: 1.05rem; font-weight: 700; color: var(--ink); }
.data-badge-mese { font-size: .75rem; font-weight: 600; color: var(--accent-text); text-transform: uppercase; letter-spacing: .04em; }
.scadenza-testo { display: flex; flex-direction: column; gap: 2px; min-width: 0; flex: 1; }
.scadenza-tipo { font-size: .86rem; font-weight: 600; color: var(--ink); }
.scadenza-descrizione { font-size: .76rem; color: var(--muted); overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.badge-prossima { flex: none; font-size: .75rem; font-weight: 700; text-transform: uppercase; letter-spacing: .04em; color: var(--accent); background: var(--card); border: 1px solid var(--accent); border-radius: var(--radius-pill); padding: 3px 9px; }
.badge-fonte { font-size: .75rem; font-weight: 600; text-transform: uppercase; letter-spacing: .04em; color: var(--muted); background: var(--ground); border: 1px solid var(--line); border-radius: var(--radius-pill); padding: 3px 9px; cursor: help; }
.dot-scaduta { display: inline-block; width: 8px; height: 8px; border-radius: 50%; background: transparent; margin-left: var(--gap-sm); }
.dot-scaduta.visibile { background: var(--warn); }
.lista-scroll { max-height: 220px; overflow: auto; }


.card-intera { grid-column: 1 / -1; }
.riga-sintesi { display: flex; align-items: center; justify-content: space-between; gap: var(--gap-sm); padding: var(--gap-md) calc(2 * var(--gap-md)); font-weight: 600; }
.card-head-titolo { display: flex; align-items: center; gap: 8px; }
.maniglia-card { cursor: grab; color: var(--muted); font-size: .9rem; line-height: 1; user-select: none; }
.maniglia-card:active { cursor: grabbing; }
.card-head:focus-visible { outline: 2px solid var(--accent); outline-offset: -2px; }

.banner-regole {
  background: var(--warn-bg);
  color: var(--warn);
  padding: 10px 16px;
  border-radius: var(--radius-md);
  margin-bottom: 16px;
  font-size: var(--font-size-sm);
  display: flex; align-items: center; gap: 10px; flex-wrap: wrap;
}
.banner-link-btn {
  background: none; border: none; padding: 0;
  color: inherit; font-weight: 600; font-size: inherit;
  text-decoration: underline; cursor: pointer;
}
</style>

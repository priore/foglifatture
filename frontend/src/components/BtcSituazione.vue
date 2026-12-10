<script setup>
// Situazione Bitcoin dell'anno scelto: mercato, BTC detenuti, incassi, plusvalenze e quadro RW.
// La pagina che la monta chiama `ricarica()` quando cambiano i movimenti.
import { ref, computed, onMounted, watch } from 'vue';
import { annoSelezionato } from '../composables/useAnnoSelezionato.js';
import { formattaEuro } from '../composables/useFormati.js';
import { useBtcLive } from '../composables/useBtcLive.js';
import * as calcoli from '../composables/useCalcoliDashboard.js';
import SelectField from './common/SelectField.vue';
import AiutoTermine from './common/AiutoTermine.vue';
import LineChart from './LineChart.vue';
import BtcValoreLive from './BtcValoreLive.vue';
import QuadroRwCripto from './QuadroRwCripto.vue';
import { soloUltima } from '../composables/useSoloUltima.js';
import { api } from '../services/api.js';

const dashboard = ref(null);
const errore = ref('');
const { aggiorna: aggiornaSaldoLive } = useBtcLive();
const richiestaDati = soloUltima();
const richiestaValore = soloUltima();
const richiestaFiscale = soloUltima();
function formattaData(valore) {
  return new Date(valore).toLocaleDateString('it-IT');
}
async function carica() {
  errore.value = '';
  const attuale = richiestaDati();
  try {
    const r = await api.dashboardForfettario(annoSelezionato.value);
    if (!attuale()) return; // superata da una richiesta più recente
    dashboard.value = r;
    caricaValoreAttualeBtc();
    caricaFiscaleBtc();
  } catch (err) {
    if (!attuale()) return;
    azzera(); // niente card con i dati di prima sotto un errore
    errore.value = err.message;
  }
}

// Card BTC (FP-011, riepilogo dashboard): TXID abbreviato per la tabella rate.
function abbreviaTxid(txid) {
  return `${txid.slice(0, 4)}…${txid.slice(-4)}`;
}

// Valore attuale controvalore BTC: fetch automatica ad ogni cambio anno (deroga
// esplicita al pattern privacy-IP-solo-su-click, approvata dall'utente per questa card),
// solo se ci sono BTC incassati nell'anno.
const valoreAttualeBtc = ref(null);
const erroreValoreAttualeBtc = ref('');
const caricandoValoreAttualeBtc = ref(false);
async function caricaValoreAttualeBtc() {
  const attuale = richiestaValore();
  caricandoValoreAttualeBtc.value = false;
  valoreAttualeBtc.value = null;
  erroreValoreAttualeBtc.value = '';
  if (!dashboard.value.cassa.btc.rate) return;
  caricandoValoreAttualeBtc.value = true;
  try {
    const risposta = await api.cambioAttualeBtc();
    if (!attuale()) return;
    const cambioOggi = risposta?.bitcoin?.eur;
    if (!cambioOggi) throw new Error('Cambio non disponibile');
    const btc = dashboard.value.cassa.btc;
    const controvaloreOggi = Number((btc.satoshi / 1e8 * cambioOggi).toFixed(2));
    valoreAttualeBtc.value = { cambioOggi, controvaloreOggi, differenza: Number((controvaloreOggi - btc.eur).toFixed(2)) };
  } catch (err) {
    if (attuale()) erroreValoreAttualeBtc.value = err.message;
  } finally {
    if (attuale()) caricandoValoreAttualeBtc.value = false;
  }
}

// Card fiscali BTC (FP-012/013): un'unica chiamata riepilogo annuale alimenta Quadro RW,
// Plusvalenze anno e il costo di carico LIFO della card Valore attuale.
const fiscaleBtc = ref(null);
const erroreFiscaleBtc = ref('');
const erroreSalvaPrezzoBtc = ref(''); // salvataggio di un prezzo: il Quadro RW resta a video per riprovare
const prezzo1231Btc = ref('');
const prezzoInizioBtc = ref('');
const salvandoPrezzoBtc = ref(false);
async function caricaFiscaleBtc() {
  erroreFiscaleBtc.value = '';
  erroreSalvaPrezzoBtc.value = '';
  const attuale = richiestaFiscale();
  try {
    const r = await api.rwBtc(annoSelezionato.value);
    if (!attuale()) return;
    fiscaleBtc.value = r;
    prezzo1231Btc.value = fiscaleBtc.value.ivca?.valoreMercato != null ? String(fiscaleBtc.value.ivca.valoreMercato).replace('.', ',') : '';
    prezzoInizioBtc.value = fiscaleBtc.value.prezzi?.inizio ? String(fiscaleBtc.value.prezzi.inizio.valore).replace('.', ',') : '';
    recuperaPrezziMancanti();
  } catch (err) {
    if (!attuale()) return;
    fiscaleBtc.value = null;
    erroreFiscaleBtc.value = err.message;
  }
}
// Prezzi al 31/12 mancanti: recuperati e salvati in automatico (una sola volta per anno, se la data è passata)
// dall'exchange di riferimento, con la fonte. Restano correggibili a mano («inserito a mano»).
const recuperoTentato = new Set();
const erroreExchangeBtc = ref('');
const exchangeBtcEtichette = { binance: 'Binance', coinbase: 'Coinbase', kraken: 'Kraken', onetrading: 'One Trading' };
const salvaPrezzoAutomatico = async (anno) => {
  const r = await api.prezzoStoricoBtc(anno);
  await api.impostaValoreMercatoBtc(anno, r.prezzoEurBtc, r.fonte);
};
async function recuperaPrezziMancanti() {
  const f = fiscaleBtc.value;
  if (!f?.ivca) return;
  const anno = annoSelezionato.value;
  const mancanti = [];
  if (f.ivca.valoreInizio == null) mancanti.push(anno - 1);
  if (f.ivca.mancaValoreMercato && f.saldo.satoshi > 0) mancanti.push(anno);
  const da = mancanti.filter((a) => a < new Date().getFullYear() && !recuperoTentato.has(a));
  if (!da.length) return;
  da.forEach((a) => recuperoTentato.add(a));
  const esiti = await Promise.allSettled(da.map(salvaPrezzoAutomatico));
  if (esiti.some((e) => e.status === 'fulfilled')) await caricaFiscaleBtc();
}
// Riporta al valore automatico (exchange di riferimento) i prezzi indicati, anche se modificati a mano.
async function ripristinaPrezziAutomatici(anni) {
  erroreExchangeBtc.value = '';
  const esiti = await Promise.allSettled(anni.filter((a) => a < new Date().getFullYear()).map(salvaPrezzoAutomatico));
  const fallito = esiti.find((e) => e.status === 'rejected');
  if (fallito) erroreExchangeBtc.value = fallito.reason.message;
  await caricaFiscaleBtc();
}
// Cambio exchange: i prezzi recuperati in automatico si riallineano, quelli inseriti a mano restano.
async function cambiaExchangeBtc(valore) {
  const anno = annoSelezionato.value;
  erroreExchangeBtc.value = '';
  try {
    await api.impostaExchangeRiferimentoBtc(valore || null);
    // Sempre l'anno da cui si è partiti, anche se intanto se ne guarda un altro (la ricarica finale mostra quello a video).
    const p = (await api.rwBtc(anno)).prezzi;
    await ripristinaPrezziAutomatici([p.inizio, p.fine].map((x, i) => (x && !x.manuale ? anno - 1 + i : null)).filter(Boolean));
  } catch (err) {
    erroreExchangeBtc.value = err.message;
  }
}
// Prezzo scritto nel campo (virgola o punto), null se non è un numero > 0: Invio non deve inviare 0 o NaN.
const prezzoValido = (testo) => {
  let t = String(testo ?? '').trim();
  if (/^[1-9]\d{0,2}(\.\d{3})+(,\d+)?$/.test(t)) t = t.replaceAll('.', ''); // «92.000» = novantaduemila, non 92
  t = t.replace(',', '.');
  if (!/^(\d+(\.\d*)?|\.\d+)$/.test(t)) return null; // solo cifre: niente esadecimali o notazione esponenziale
  const n = Number(t);
  return Number.isFinite(n) && n > 0 ? n : null;
};
async function salvaPrezzo1231Btc() {
  const prezzo = prezzoValido(prezzo1231Btc.value);
  if (salvandoPrezzoBtc.value || prezzo === null) return;
  salvandoPrezzoBtc.value = true;
  erroreSalvaPrezzoBtc.value = '';
  try {
    await api.impostaValoreMercatoBtc(annoSelezionato.value, prezzo);
    await caricaFiscaleBtc();
  } catch (err) {
    erroreSalvaPrezzoBtc.value = err.message;
  } finally {
    salvandoPrezzoBtc.value = false;
  }
}
async function salvaPrezzoInizioBtc() {
  const prezzo = prezzoValido(prezzoInizioBtc.value);
  if (salvandoPrezzoBtc.value || prezzo === null) return;
  salvandoPrezzoBtc.value = true;
  erroreSalvaPrezzoBtc.value = '';
  try {
    await api.impostaValoreMercatoBtc(annoSelezionato.value - 1, prezzo);
    await caricaFiscaleBtc();
  } catch (err) {
    erroreSalvaPrezzoBtc.value = err.message;
  } finally {
    salvandoPrezzoBtc.value = false;
  }
}
// Possesso nell'anno: saldo al 31/12 oppure BTC detenuti e poi ceduti (righe IVCA per periodo).
const detenzioneBtc = computed(() => !!fiscaleBtc.value && (fiscaleBtc.value.saldo.satoshi > 0 || (fiscaleBtc.value.ivca?.dettaglioPerLotto.length ?? 0) > 0));
// Plusvalenza latente: BTC detenuti al 31/12 valorizzati al prezzo di mercato attuale meno costo LIFO.
const latenteBtc = computed(() => {
  const s = fiscaleBtc.value?.saldo;
  if (!s || !s.satoshi || !prezzoMercatoBtc.value) return null;
  return Number((s.satoshi / 1e8 * prezzoMercatoBtc.value.eur - s.costoTotaleEur).toFixed(2));
});

// Andamento cambio EUR/BTC storico delle rate dell'anno, per il grafico lineare della card.
const andamentoCambioBtc = computed(() => {
  if (!dashboard.value) return [];
  return [...dashboard.value.cassa.btc.elenco]
    .sort((a, b) => a.data.localeCompare(b.data))
    .map((r) => ({ etichetta: formattaData(r.data), valore: r.cambioEurBtc, valoreTesto: formattaEuro(r.cambioEurBtc) }));
});

// Card "Valore BTC di mercato": prezzo attuale + variazione 24h + storico 30gg, indipendente
// dagli incassi (utile anche in anni senza rate BTC). Fetch al mount della pagina, non per anno.
const prezzoMercatoBtc = ref(null);
const storicoMercatoBtc = ref([]);
const erroreMercatoBtc = ref('');
const caricandoMercatoBtc = ref(false);
async function caricaMercatoBtc() {
  caricandoMercatoBtc.value = true;
  erroreMercatoBtc.value = '';
  try {
    // Due chiamate CoinGecko separate e non critiche a vicenda: se lo storico fallisce
    // (es. rate limit) il prezzo attuale resta comunque visibile, solo senza sparkline.
    const [rispPrezzo, rispStorico] = await Promise.allSettled([api.prezzoMercatoBtc(), api.storicoPrezzoMercatoBtc()]);
    if (rispPrezzo.status === 'rejected') throw new Error(`Prezzo non disponibile (${rispPrezzo.reason?.message ?? 'errore rete'})`);
    const eur = rispPrezzo.value?.bitcoin?.eur;
    if (!eur) throw new Error('Prezzo non disponibile');
    prezzoMercatoBtc.value = { eur, variazione24h: rispPrezzo.value.bitcoin.eur_24h_change };

    if (rispStorico.status === 'fulfilled') {
      storicoMercatoBtc.value = calcoli.storicoGiornaliero(rispStorico.value?.prices);
    }
  } catch (err) {
    erroreMercatoBtc.value = err.message;
  } finally {
    caricandoMercatoBtc.value = false;
  }
}

function ricarica() {
  carica();
  aggiornaSaldoLive(true);
}
onMounted(() => {
  carica();
  caricaMercatoBtc();
});
// Via card e prezzi a video, scartando le richieste in corso.
function azzera() {
  richiestaValore();
  richiestaFiscale();
  dashboard.value = null;
  fiscaleBtc.value = null;
  valoreAttualeBtc.value = null;
  erroreValoreAttualeBtc.value = '';
  caricandoValoreAttualeBtc.value = false;
  prezzo1231Btc.value = '';
  prezzoInizioBtc.value = '';
}
// Cambio anno: nulla del vecchio anno resta a video, così «Salva» non ne scrive i prezzi sul nuovo.
watch(annoSelezionato, () => {
  azzera();
  carica();
});
defineExpose({ ricarica });
</script>

<template>
  <p v-if="errore" class="note-legal">Errore: {{ errore }}</p>
  <div v-if="dashboard" class="griglia-card">
    <div class="card">
      <div class="card-head">
        <span class="card-head-titolo"><h2>Valore BTC di mercato</h2></span>
      </div>
      <div class="card-body">
        <p v-if="caricandoMercatoBtc" class="note-legal">Verifico prezzo di mercato…</p>
        <p v-else-if="erroreMercatoBtc" class="note-legal">Errore: {{ erroreMercatoBtc }}</p>
        <template v-else-if="prezzoMercatoBtc">
          <div class="mercato-btc-hero">
            <span class="mercato-btc-prezzo">{{ formattaEuro(prezzoMercatoBtc.eur) }}</span>
            <span
              v-if="prezzoMercatoBtc.variazione24h != null" class="badge-variazione"
              :class="prezzoMercatoBtc.variazione24h >= 0 ? 'positiva' : 'negativa'"
            >{{ prezzoMercatoBtc.variazione24h >= 0 ? '+' : '' }}{{ prezzoMercatoBtc.variazione24h.toFixed(2) }}% 24h</span>
          </div>
          <LineChart v-if="storicoMercatoBtc.length > 1" :punti="storicoMercatoBtc" scala-relativa sparkline />
          <p class="note-legal" style="margin-top:12px">Prezzo di mercato BTC/EUR, indipendente dagli incassi registrati — fonte CoinGecko.</p>
        </template>
      </div>
    </div>

    <div class="card">
      <div class="card-head">
        <span class="card-head-titolo"><h2>Valore BTC detenuti</h2></span>
      </div>
      <div class="card-body">
        <BtcValoreLive tipo="detenuti" />
      </div>
    </div>

    <div class="card">
      <div class="card-head">
        <span class="card-head-titolo"><h2>Valore attuale</h2></span>
      </div>
      <div class="card-body">
        <p v-if="caricandoValoreAttualeBtc" class="note-legal">Verifico cambio attuale…</p>
        <p v-else-if="erroreValoreAttualeBtc" class="note-legal">Errore: {{ erroreValoreAttualeBtc }}</p>
        <template v-if="valoreAttualeBtc">
          <div class="mini-stat-row">
            <div class="mini-stat"><span class="mini-stat-label">Cambio oggi</span><span class="mini-stat-value">{{ formattaEuro(valoreAttualeBtc.cambioOggi) }}</span></div>
            <div class="mini-stat"><span class="mini-stat-label">Controvalore oggi</span><span class="mini-stat-value">{{ formattaEuro(valoreAttualeBtc.controvaloreOggi) }}</span></div>
            <div
              class="mini-stat" :title="'Informativo: non è plusvalenza realizzata, BTC eventualmente già spesi non tracciati'"
            ><span class="mini-stat-label">Differenza vs registrato</span><span class="mini-stat-value" :style="{ color: valoreAttualeBtc.differenza >= 0 ? 'var(--ok)' : 'var(--warn)' }">{{ formattaEuro(valoreAttualeBtc.differenza) }}</span></div>
          </div>
          <p class="note-legal" style="margin-top:12px">Andamento cambio EUR/BTC delle rate incassate nel {{ dashboard.anno }}:</p>
          <LineChart v-if="andamentoCambioBtc.length > 1" :punti="andamentoCambioBtc" />
        </template>
        <template v-if="fiscaleBtc && fiscaleBtc.saldo.satoshi > 0">
          <div class="mini-stat-row">
            <div class="mini-stat" :title="'Costo di carico LIFO dei BTC detenuti al 31/12/' + dashboard.anno"><span class="mini-stat-label">Costo di carico LIFO</span><span class="mini-stat-value">{{ formattaEuro(fiscaleBtc.saldo.costoTotaleEur) }}</span></div>
            <div v-if="latenteBtc != null" class="mini-stat" title="Non realizzata: diventa plusvalenza tassabile solo con la cessione"><span class="mini-stat-label">Plusvalenza latente</span><span class="mini-stat-value" :style="{ color: latenteBtc >= 0 ? 'var(--ok)' : 'var(--warn)' }">{{ formattaEuro(latenteBtc) }}</span></div>
          </div>
          <p class="avviso-riga avviso-info">Latente = BTC detenuti al 31/12/{{ dashboard.anno }} al prezzo di mercato attuale meno costo LIFO. Non è reddito finché non cedi.</p>
        </template>
        <p v-if="!valoreAttualeBtc && !(fiscaleBtc && fiscaleBtc.saldo.satoshi > 0) && !caricandoValoreAttualeBtc && !erroreValoreAttualeBtc" class="note-legal">Nessun BTC detenuto o incassato nel {{ dashboard.anno }}.</p>
      </div>
    </div>

    <div class="card">
      <div class="card-head">
        <span class="card-head-titolo"><h2>Riepilogo Bitcoin</h2></span>
      </div>
      <div class="card-body">
        <template v-if="dashboard.cassa.btc.rate > 0">
          <div class="mini-stat-row">
            <div class="mini-stat"><span class="mini-stat-label">Incassato in BTC</span><span class="mini-stat-value">{{ formattaEuro(dashboard.cassa.btc.eur) }}</span></div>
            <div class="mini-stat"><span class="mini-stat-label">BTC totali</span><span class="mini-stat-value">{{ (dashboard.cassa.btc.satoshi / 1e8).toFixed(8) }}</span></div>
            <div class="mini-stat"><span class="mini-stat-label">Rate</span><span class="mini-stat-value">{{ dashboard.cassa.btc.rate }}</span></div>
            <div class="mini-stat"><span class="mini-stat-label">Cambio medio</span><span class="mini-stat-value">{{ formattaEuro(dashboard.cassa.btc.cambioMedio) }}</span></div>
          </div>
          <p class="note-legal" style="margin-top:12px">{{ dashboard.cassa.btc.percentualeSuIncassato }}% dell'incassato per cassa.</p>
        </template>
        <template v-else>
          <p class="note-legal">Nessun incasso BTC nel {{ dashboard.anno }}.</p>
          <router-link v-if="!dashboard.cassa.btc.walletConfigurati" to="/impostazioni?da=1" class="btn btn-primary azione-app">Configura un wallet BTC in Impostazioni</router-link>
          <p v-else class="nota-piede">Registra un incasso BTC dalla pagina fattura.</p>
        </template>
      </div>
    </div>

    <div class="card" :class="{ 'card-intera': detenzioneBtc }">
      <div class="card-head">
        <span class="card-head-titolo"><h2>Plusvalenze {{ dashboard.anno }}</h2></span>
      </div>
      <div class="card-body">
        <p v-if="erroreFiscaleBtc" class="avviso-riga avviso-warn" role="alert">{{ erroreFiscaleBtc }}</p>
        <p v-else-if="!fiscaleBtc" class="note-legal">Caricamento…</p>
        <template v-else-if="fiscaleBtc.plusvalenze.applicabile">
          <div v-if="fiscaleBtc.plusvalenze.cessioni.length" class="mini-stat-row">
            <div class="mini-stat"><span class="mini-stat-label">Plusvalenze</span><span class="mini-stat-value" style="color:var(--ok)">{{ formattaEuro(fiscaleBtc.plusvalenze.plusvalenze) }}</span></div>
            <div class="mini-stat"><span class="mini-stat-label">Minusvalenze</span><span class="mini-stat-value" style="color:var(--warn)">{{ formattaEuro(fiscaleBtc.plusvalenze.minusvalenze) }}</span></div>
            <div class="mini-stat" title="Netto dell'anno meno minusvalenze riportate dai 4 anni precedenti"><span class="mini-stat-label">Base imponibile</span><span class="mini-stat-value">{{ formattaEuro(fiscaleBtc.plusvalenze.baseImponibile) }}</span></div>
            <div class="mini-stat"><span class="mini-stat-label">Imposta ({{ fiscaleBtc.plusvalenze.aliquota }}%)</span><span class="mini-stat-value">{{ formattaEuro(fiscaleBtc.plusvalenze.imposta) }}</span></div>
          </div>
          <p v-else class="note-legal">Nessuna cessione BTC nel {{ dashboard.anno }}.</p>
          <p v-if="fiscaleBtc.plusvalenze.minusvalenzeRiportabili.length" class="note-legal" style="margin-top:12px">
            Minusvalenze riportabili: <span v-for="(r, i) in fiscaleBtc.plusvalenze.minusvalenzeRiportabili" :key="r.anno">{{ i ? ', ' : '' }}{{ r.anno }} {{ formattaEuro(r.residuo) }}</span>.
          </p>
          <p v-for="a in fiscaleBtc.plusvalenze.avvisi" :key="a" class="avviso-riga avviso-warn">{{ a }}</p>
          <p class="nota-piede">Dettaglio per cessione nel Registro BTC qui sotto. Imposta sostitutiva da versare a saldo (codice 1715), quadro RT.</p>
        </template>
        <template v-else>
          <p class="note-legal">{{ dashboard.anno < 2026 ? 'Plusvalenze cripto calcolate dal 2026.' : 'Regole cripto non attive per il ' + dashboard.anno + '.' }}</p>
          <router-link v-if="dashboard.anno >= 2026" to="/impostazioni?da=1" class="btn btn-blue">Riconferma le regole fiscali</router-link>
        </template>
      </div>
    </div>

    <div class="card" :class="{ 'card-intera': detenzioneBtc }">
      <div class="card-head">
        <span class="card-head-titolo"><h2>Quadro RW</h2></span>
      </div>
      <div class="card-body">
        <p v-if="erroreFiscaleBtc" class="avviso-riga avviso-warn" role="alert">{{ erroreFiscaleBtc }}</p>
        <p v-else-if="!fiscaleBtc" class="note-legal">Caricamento…</p>
        <template v-else-if="fiscaleBtc.ivca">
          <template v-if="detenzioneBtc">
            <QuadroRwCripto :rw="fiscaleBtc" :anno="dashboard.anno" />
            <div class="field" style="margin-top:12px">
              <label>Exchange di riferimento per il prezzo al 31/12</label>
              <SelectField
                titolo="Exchange di riferimento" descrizione="Il prezzo al 31/12 si rileva sull'exchange dove hai acquistato o, in mancanza, dove effettui la maggior parte delle operazioni"
                :model-value="fiscaleBtc.exchange.riferimento ?? ''" @change="cambiaExchangeBtc"
              >
                <option value="">Automatico: {{ exchangeBtcEtichette[fiscaleBtc.exchange.prevalente] ?? 'Binance (nessuna operazione con exchange registrata)' }}</option>
                <option v-for="e in fiscaleBtc.exchange.noti" :key="e" :value="e">{{ exchangeBtcEtichette[e] ?? e }}{{ fiscaleBtc.exchange.supportati.includes(e) ? '' : ' (prezzo da inserire a mano)' }}</option>
              </SelectField>
              <p v-if="erroreExchangeBtc" class="avviso-riga avviso-warn" role="alert">{{ erroreExchangeBtc }}</p>
            </div>
            <div v-if="fiscaleBtc.ivca.valoreInizio == null || fiscaleBtc.prezzi.inizio" class="field" style="margin-top:12px">
              <label for="prezzo-inizio">Prezzo EUR/BTC al 31/12/{{ dashboard.anno - 1 }} {{ fiscaleBtc.prezzi.inizio ? '(valore iniziale, colonna 7)' : '(da inserire per il valore iniziale, colonna 7)' }}</label>
              <div style="display:flex;gap:8px">
                <input id="prezzo-inizio" v-model="prezzoInizioBtc" type="text" inputmode="decimal" placeholder="0,00" style="flex:1" @keydown.enter.prevent="salvaPrezzoInizioBtc">
                <button type="button" class="btn btn-ok" :disabled="salvandoPrezzoBtc || prezzoValido(prezzoInizioBtc) === null" :title="prezzoValido(prezzoInizioBtc) === null ? 'Scrivi un prezzo maggiore di zero' : undefined" @click="salvaPrezzoInizioBtc">{{ salvandoPrezzoBtc ? 'Salvataggio…' : 'Salva' }}</button>
              </div>
              <p v-if="fiscaleBtc.prezzi.inizio" class="note-legal">
                {{ fiscaleBtc.prezzi.inizio.manuale ? 'Inserito a mano' : fiscaleBtc.prezzi.inizio.fonte }}
                <a v-if="fiscaleBtc.prezzi.inizio.manuale && dashboard.anno - 1 < new Date().getFullYear()" href="#" @click.prevent="ripristinaPrezziAutomatici([dashboard.anno - 1])">Ripristina il valore automatico</a>
              </p>
            </div>
            <p v-if="erroreSalvaPrezzoBtc" class="avviso-riga avviso-warn" role="alert">Prezzo non salvato: {{ erroreSalvaPrezzoBtc }}</p>
            <p v-if="fiscaleBtc.saldo.satoshi === 0" class="avviso-riga avviso-info">
              Saldo al 31/12 = 0, ma BTC detenuti nell'anno: IVCA stimata {{ formattaEuro(fiscaleBtc.ivca.impostaLorda) }}, rigo RW da compilare.
            </p>
            <p v-else-if="fiscaleBtc.ivca.impostaLorda > 0 && fiscaleBtc.ivca.impostaDaVersare === 0" class="avviso-riga avviso-info">
              IVCA {{ formattaEuro(fiscaleBtc.ivca.impostaLorda) }} sotto 12 €: nessun versamento, rigo RW da compilare.
            </p>
            <div v-if="fiscaleBtc.saldo.satoshi > 0" class="field" style="margin-top:12px">
              <label for="prezzo-1231">Prezzo EUR/BTC al 31/12/{{ dashboard.anno }}{{ fiscaleBtc.ivca.mancaValoreMercato ? ' (da inserire per calcolare l\'IVCA)' : '' }}</label>
              <div style="display:flex;gap:8px">
                <input id="prezzo-1231" v-model="prezzo1231Btc" type="text" inputmode="decimal" placeholder="0,00" style="flex:1" @keydown.enter.prevent="salvaPrezzo1231Btc">
                <button type="button" class="btn btn-ok" :disabled="salvandoPrezzoBtc || prezzoValido(prezzo1231Btc) === null" :title="prezzoValido(prezzo1231Btc) === null ? 'Scrivi un prezzo maggiore di zero' : undefined" @click="salvaPrezzo1231Btc">{{ salvandoPrezzoBtc ? 'Salvataggio…' : 'Salva' }}</button>
              </div>
              <p v-if="fiscaleBtc.prezzi.fine" class="note-legal">
                {{ fiscaleBtc.prezzi.fine.manuale ? 'Inserito a mano' : fiscaleBtc.prezzi.fine.fonte }}
                <a v-if="fiscaleBtc.prezzi.fine.manuale && dashboard.anno < new Date().getFullYear()" href="#" @click.prevent="ripristinaPrezziAutomatici([dashboard.anno])">Ripristina il valore automatico</a>
              </p>
            </div>
          </template>
          <p v-else class="note-legal">Nessun BTC detenuto nel {{ dashboard.anno }}.</p>
        </template>
        <template v-else>
          <p class="note-legal">Regole cripto non attive per il {{ dashboard.anno }}.</p>
          <router-link to="/impostazioni?da=1" class="btn btn-blue">Riconferma le regole fiscali</router-link>
        </template>
      </div>
    </div>

    <div class="card card-intera" :style="{ display: 'flex', flexDirection: 'column' }">
      <div class="card-head">
        <span class="card-head-titolo"><h2>Rate incassate in BTC</h2></span>
      </div>
      <div class="card-body" style="display:flex;flex-direction:column;flex:1">
        <p v-if="!dashboard.cassa.btc.elenco.length" class="note-legal">Nessuna rata BTC nel {{ dashboard.anno }}.</p>
        <div v-else class="lista-scroll"><table class="data-table">
          <thead>
            <tr><th>Fattura</th><th>Data</th><th>BTC</th><th>Cambio</th><th>EUR</th><th>Codice transazione<AiutoTermine termine="txid" /></th></tr>
          </thead>
          <tbody>
            <tr v-for="r in dashboard.cassa.btc.elenco" :key="`${r.anno}-${r.mese}-${r.clienteId}-${r.numero}-${r.txid}`">
              <td>Fattura {{ r.numero }}</td>
              <td>{{ formattaData(r.data) }}</td>
              <td>{{ (r.satoshi / 1e8).toFixed(8) }}</td>
              <td>{{ formattaEuro(r.cambioEurBtc) }}</td>
              <td>{{ formattaEuro(r.eur) }}</td>
              <td><a class="link-txid" :href="`https://mempool.space/tx/${r.txid}`" target="_blank" rel="noopener">{{ abbreviaTxid(r.txid) }}</a></td>
            </tr>
          </tbody>
        </table></div>
      </div>
    </div>
  </div>
</template>

<style scoped>
.link-txid { color: var(--cyan-soft-ink); text-decoration: underline; }
.link-txid:visited { color: var(--cyan-soft-ink); }
.nota-piede { margin-top: auto; padding-top: 10px; font-size: .75rem; color: var(--muted); }
.mini-stat-row { display: flex; gap: 12px; margin-top: 16px; }
.mini-stat { flex: 1; background: var(--ground); border: 1px solid var(--line); border-radius: var(--radius-md); padding: 8px 12px; display: flex; flex-direction: column; gap: 2px; }
.mini-stat-label { font-size: .75rem; color: var(--muted); text-transform: uppercase; letter-spacing: .03em; }
.mini-stat-value { font-size: .92rem; font-weight: 700; color: var(--ink); }
.avviso-riga { margin-top: 8px; font-size: .74rem; padding: 6px 10px; border-radius: var(--radius-sm); }
.avviso-warn { background: var(--warn-bg); color: var(--warn); font-weight: 600; }
.avviso-info { background: var(--ground); border: 1px solid var(--line); color: var(--ink-soft); }
.badge-fonte { font-size: .75rem; font-weight: 600; text-transform: uppercase; letter-spacing: .04em; color: var(--muted); background: var(--ground); border: 1px solid var(--line); border-radius: var(--radius-pill); padding: 3px 9px; cursor: help; }
.lista-scroll { max-height: 220px; overflow: auto; }
.mercato-btc-hero { display: flex; align-items: baseline; gap: 10px; flex-wrap: wrap; }
.mercato-btc-prezzo { font-size: 1.6rem; font-weight: 700; color: var(--ink); }
.card-intera { grid-column: 1 / -1; }
.card-head-titolo { display: flex; align-items: center; gap: 8px; }
</style>

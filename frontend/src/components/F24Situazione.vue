<script setup>
// Situazione F24 dell'anno scelto: versamenti stimati, bollo, crediti compensabili e prospetto della dichiarazione.
// La pagina che la monta chiama `ricarica()` quando cambia i versamenti.
import { ref, computed, onMounted, watch } from 'vue';
import { useRouter } from 'vue-router';
import { chiediConferma, chiediScelta } from '../composables/useConferma.js';
import { formattaEuro } from '../composables/useFormati.js';
import SelectField from './common/SelectField.vue';
import DateField from './common/DateField.vue';
import ModuloPopup from './common/ModuloPopup.vue';
import ProspettoDichiarazione from './ProspettoDichiarazione.vue';
import { soloUltima } from '../composables/useSoloUltima.js';
import { api } from '../services/api.js';

const props = defineProps({ anno: { type: Number, required: true } });
const router = useRouter();
function vaiARegole() { router.push({ path: '/impostazioni', query: { passo: 'Regole fiscali' } }); }
function formattaData(valore) {
  return new Date(valore).toLocaleDateString('it-IT');
}

const versamentiStimati = ref(null);
const prospettoDichiarazione = ref(null);
const erroreProspetto = ref('');
// Conferma «Ho verificato gli importi» per scadenza: abilita il download del PDF F24 (solo UI).
const f24Verificati = ref({});
function scaricaF24(indice, conMaggiorazione) {
  window.open(api.urlF24Pdf(props.anno, indice, conMaggiorazione), '_blank');
}
const SENZA_MAGGIORAZIONE = 'Questa scadenza non prevede maggiorazione';
const haMaggiorazione = (sc) => Math.abs(sc.totaleConMaggiorazione - sc.totale) >= 0.01;
const rateSaldoSelezionato = ref(1);
const salvatoreRate = ref(false);
const erroreRate = ref('');
const erroreStime = ref('');
const erroreBollo = ref('');
const erroreElencoCrediti = ref('');
const richiestaStime = soloUltima();
const richiestaBollo = soloUltima();
const richiestaProspetto = soloUltima();
const richiestaCrediti = soloUltima();
const bolloTrimestrale = ref(null);
const creditiResidui = ref([]);
const nuovoCredito = ref({ sezione: 'erario', codice: '', annoRiferimento: new Date().getFullYear() - 1, importo: null, utilizzabileDal: '', descrizione: '' });
const erroreCrediti = ref('');
const eliminandoCredito = ref(null);

async function caricaProspettoDichiarazione() {
  prospettoDichiarazione.value = null;
  erroreProspetto.value = '';
  const attuale = richiestaProspetto();
  try {
    const r = await api.prospettoDichiarazione(props.anno);
    if (attuale()) prospettoDichiarazione.value = r;
  } catch (e) { if (attuale()) erroreProspetto.value = e.message; }
}

async function caricaVersamentiStimati() {
  const attuale = richiestaStime();
  // Importi in ricarica: via quelli a video e la loro verifica, così non si scarica un F24 non controllato.
  versamentiStimati.value = null;
  f24Verificati.value = {};
  erroreStime.value = '';
  try {
    const r = await api.versamentiStimati(props.anno);
    if (!attuale()) return; // superata da una richiesta più recente
    versamentiStimati.value = r;
    f24Verificati.value = {};
  } catch (err) {
    if (attuale()) erroreStime.value = err.message;
    return;
  }
  if (!attuale()) return;
  if (versamentiStimati.value?._dettagli?.nRate != null) {
    rateSaldoSelezionato.value = versamentiStimati.value._dettagli.nRate;
  }
}

async function cambiaRateSaldo(n) {
  rateSaldoSelezionato.value = n;
  salvatoreRate.value = true;
  erroreRate.value = '';
  try {
    await api.salvaRateSaldo(n);
    await caricaVersamentiStimati();
  } catch (err) {
    erroreRate.value = err.message;
    await caricaVersamentiStimati(); // la scelta a video torna a quella salvata
  } finally {
    salvatoreRate.value = false;
  }
}

async function caricaBolloTrimestrale() {
  const attuale = richiestaBollo();
  erroreBollo.value = '';
  try {
    const r = await api.bolloTrimestrale(props.anno);
    if (attuale()) bolloTrimestrale.value = r;
  } catch (err) {
    if (attuale()) erroreBollo.value = err.message;
  }
}

const NOMI_TRIM = ['', 'I', 'II', 'III', 'IV'];
// Trimestri raggruppati per data di versamento; in cima il IV trimestre dell'anno prima finché non scade.
const scadenzeDelBollo = computed(() => {
  const b = bolloTrimestrale.value;
  const gruppi = new Map();
  for (const q of [...(b?.arretrati ?? []), ...(b?.trimestri ?? [])]) {
    const chiave = `${q.anno}-${q.scadenzaTrimestre}`;
    if (!gruppi.has(chiave)) gruppi.set(chiave, { chiave, anno: q.anno, trimestre: q.scadenzaTrimestre, data: q.data, quote: [] });
    gruppi.get(chiave).quote.push(q);
  }
  return [...gruppi.values()].map((g) => ({ ...g, daVersare: g.quote.reduce((tot, q) => tot + q.residuo, 0) }));
});
const conRinvio = computed(() => scadenzeDelBollo.value.some((g) => g.quote.some((q) => q.scadenzaTrimestre !== q.trimestre)));

function statoQuota(q) {
  if (!q.pagatoIl) return 'Da versare';
  const pagato = `Pagato: ${formattaEuro(q.pagato)}, segnato il ${formattaData(q.pagatoIl)}`;
  return q.residuo > 0 ? `${pagato}. Restano da versare ${formattaEuro(q.residuo)}` : pagato;
}

const salvandoBollo = ref(false);
const erroreSegnaBollo = ref('');
async function cambiaPagato(azione) {
  salvandoBollo.value = true;
  erroreSegnaBollo.value = '';
  try {
    await azione();
  } catch (err) {
    erroreSegnaBollo.value = err.message;
  }
  await caricaBolloTrimestrale();
  salvandoBollo.value = false;
}
async function segnaPagato(q) {
  if (!(await chiediConferma(`Segnare come pagato il bollo del ${NOMI_TRIM[q.trimestre]} trimestre ${q.anno} (${formattaEuro(q.residuo)})? L'app non paga nulla: tiene solo il conto.`, { titolo: 'Segna come pagato', ok: 'Segna pagato' }))) return;
  await cambiaPagato(() => api.segnaBolloPagato(q.anno, q.trimestre, q.importo));
}
async function annullaPagato(q) {
  if (!(await chiediConferma(`Il bollo del ${NOMI_TRIM[q.trimestre]} trimestre ${q.anno} torna tutto da versare.`, { titolo: 'Annullare il pagamento segnato?', ok: 'Annulla pagato' }))) return;
  await cambiaPagato(() => api.annullaBolloPagato(q.anno, q.trimestre));
}
function scaricaF24Bollo(g) {
  window.open(api.urlBolloF24Pdf(g.anno, g.trimestre), '_blank');
}

async function caricaCreditiResidui() {
  const attuale = richiestaCrediti();
  erroreElencoCrediti.value = '';
  try {
    const r = await api.creditiResiduiF24();
    if (attuale()) creditiResidui.value = r;
  } catch (err) {
    if (!attuale()) return;
    creditiResidui.value = [];
    erroreElencoCrediti.value = err.message;
  }
}

let aggiungendoCredito = false;
async function aggiungiCreditoF24() {
  if (aggiungendoCredito) return; // doppio invio: un solo credito
  aggiungendoCredito = true;
  erroreCrediti.value = '';
  try {
    await api.aggiungiCreditoF24(nuovoCredito.value);
    nuovoCredito.value = { sezione: 'erario', codice: '', annoRiferimento: new Date().getFullYear() - 1, importo: null, utilizzabileDal: '', descrizione: '' };
    mostraFormCredito.value = false;
    ricarica();
  } catch (err) {
    erroreCrediti.value = err.message;
  } finally {
    aggiungendoCredito = false;
  }
}
function chiudiFormCredito() {
  mostraFormCredito.value = false;
  erroreCrediti.value = '';
}

// G-AI C.9: suggerimento AI sull'ordine di utilizzo. Invia importi/codici tributo: consenso per chiamata o permanente.
const mostraFormCredito = ref(false);
const suggerimentoCrediti = ref('');
const suggerimentoInCorso = ref(false);

async function suggerisciOrdineCrediti(consenso = {}) {
  erroreCrediti.value = '';
  suggerimentoInCorso.value = true;
  const anno = props.anno;
  try {
    const r = await api.suggerisciOrdineCrediti({ anno, ...consenso });
    if (anno === props.anno) suggerimentoCrediti.value = r.suggerimento;
  } catch (err) {
    if (anno !== props.anno) return; // anno cambiato: niente errore né richiesta di consenso
    if (err.codice === 'AUTORIZZAZIONE_RICHIESTA') return chiediConsensoAi();
    erroreCrediti.value = err.message;
  } finally {
    suggerimentoInCorso.value = false;
  }
}

async function chiediConsensoAi() {
  const scelta = await chiediScelta('Il suggerimento invia all\'AI importi e codici tributo dei tuoi crediti e delle prossime scadenze F24. «Sì, sempre» vale anche per l\'assistente AI (che invia anche le fatture con il nome del cliente) e per la lettura dei file Bitcoin, e si può revocare in Impostazioni → AI.', { titolo: 'Inviare i dati all\'AI?', ok: 'Sì, questa volta', alternativa: 'Sì, sempre' });
  if (scelta === 'ok') await suggerisciOrdineCrediti({ conferma: true });
  else if (scelta === 'alternativa') await suggerisciOrdineCrediti({ conferma: true, ricorda: true });
}

async function eliminaCreditoF24(id) {
  if (!(await chiediConferma('Eliminare il credito registrato?', { titolo: 'Elimina credito', ok: 'Elimina' }))) return;
  erroreCrediti.value = '';
  eliminandoCredito.value = id;
  try {
    await api.eliminaCreditoF24(id);
    ricarica();
  } catch (err) {
    erroreCrediti.value = err.message;
  } finally {
    eliminandoCredito.value = null;
  }
}

function ricarica() {
  caricaVersamentiStimati();
  caricaProspettoDichiarazione();
  caricaBolloTrimestrale();
  caricaCreditiResidui();
}
onMounted(ricarica);
// Il suggerimento AI vale per le scadenze dell'anno in cui è stato chiesto.
watch(() => props.anno, () => { suggerimentoCrediti.value = ''; bolloTrimestrale.value = null; erroreSegnaBollo.value = ''; ricarica(); });
defineExpose({ ricarica });
</script>

<template>
  <div class="griglia-card">
    <!-- Card versamenti stimati F24 (FP-015) -->
    <div class="card">
      <div class="card-head">
        <span class="card-head-titolo"><h2>Versamenti stimati F24</h2></span>
        <span v-if="versamentiStimati?.regole?.provvisorie" class="badge-fonte in-attenzione" :title="versamentiStimati.regole.banner || 'Stime provvisorie'">provvisorio</span>
      </div>
      <div class="card-body">
        <p v-if="erroreStime" class="avviso-riga avviso-warn" role="alert">{{ erroreStime }}</p>
        <div v-else-if="!versamentiStimati" class="note-legal">Caricamento…</div>
        <template v-else>
          <!-- Selettore rate -->
          <p v-if="erroreRate" class="avviso-riga avviso-warn" role="alert">Rateizzazione non salvata: {{ erroreRate }}</p>
          <div class="f24-rate-row">
            <label for="rate-saldo" class="f24-rate-label">Rateizza saldo + I acconto:</label>
            <SelectField titolo="Rateizzazione del saldo" descrizione="Numero di rate per il saldo"
              id="rate-saldo"
              class="input-incasso"
              :model-value="rateSaldoSelezionato"
              :disabled="(versamentiStimati._dettagli?.maxRate ?? 1) <= 1 || salvatoreRate"
              :title="(versamentiStimati._dettagli?.maxRate ?? 1) <= 1 ? 'Rateizzazione non disponibile con questa scadenza' : ''"
              @change="cambiaRateSaldo(Number($event))"
            >
              <option v-for="n in (versamentiStimati._dettagli?.maxRate ?? 1)" :key="n" :value="n">
                {{ n === 1 ? '1 rata (unica soluzione)' : n + ' rate' }}
              </option>
            </SelectField>
            <span v-if="salvatoreRate" class="f24-saving">Salvataggio…</span>
          </div>

          <div v-if="!versamentiStimati.scadenze?.length" class="note-legal">Nessuna scadenza calcolata.</div>

          <!-- Timeline -->
          <div v-else class="f24-timeline">
            <div
              v-for="(sc, scIdx) in versamentiStimati.scadenze"
              :key="sc.data"
              class="f24-tl-item"
            >
              <div class="f24-tl-dot" :class="{ nov: sc.isNovembre }"></div>
              <div class="f24-tl-card" :class="{ open: scIdx === 0 }">
                <!-- Intestazione cliccabile -->
                <div
                  class="f24-tl-head"
                  role="button"
                  tabindex="0"
                  @click="$event.currentTarget.closest('.f24-tl-card').classList.toggle('open')"
                  @keydown.enter.prevent="$event.currentTarget.closest('.f24-tl-card').classList.toggle('open')"
                  @keydown.space.prevent="$event.currentTarget.closest('.f24-tl-card').classList.toggle('open')"
                >
                  <span class="f24-tl-data">{{ formattaData(sc.data) }}</span>
                  <span v-if="sc.rateazione" class="f24-tl-badge f24-badge-saldo">
                    Rata {{ parseInt(sc.rateazione.slice(0,2)) }}/{{ parseInt(sc.rateazione.slice(2,4)) }}
                  </span>
                  <span v-if="sc.isNovembre" class="f24-tl-badge f24-badge-nov">II acconto</span>
                  <span class="f24-tl-totale">{{ formattaEuro(sc.totale) }}</span>
                  <span v-if="haMaggiorazione(sc)" class="f24-tl-magg">
                    +0,40% {{ formattaEuro(sc.totaleConMaggiorazione) }}
                  </span>
                  <span class="f24-tl-caret" aria-hidden="true">▶</span>
                </div>
                <!-- Corpo espandibile -->
                <div class="f24-tl-body">
                  <div class="scorri-x">
                    <table class="data-table f24-table">
                      <thead>
                        <tr>
                          <th>Sezione</th><th>Codice</th><th>Anno</th>
                          <th class="num">Importo</th>
                        </tr>
                      </thead>
                      <tbody>
                        <tr
                          v-for="r in sc.righe"
                          :key="`${r.sezione}-${r.codice}-${r.annoRiferimento}`"
                          :class="{ 'f24-riga-interessi': r.codice === '1668' }"
                        >
                          <td>{{ r.sezione }}</td>
                          <td class="f24-mono" :title="r.descrizione">{{ r.codice }}</td>
                          <td>{{ r.annoRiferimento }}</td>
                          <td class="num">{{ formattaEuro(r.importo) }}</td>
                        </tr>
                      </tbody>
                      <tfoot>
                        <tr>
                          <td colspan="3" class="forte">Totale</td>
                          <td class="num totale">{{ formattaEuro(sc.totale) }}</td>
                        </tr>
                        <tr v-if="haMaggiorazione(sc)" class="f24-magg-row">
                          <td colspan="3">Con maggiorazione +0,40%</td>
                          <td class="num">{{ formattaEuro(sc.totaleConMaggiorazione) }}</td>
                        </tr>
                      </tfoot>
                    </table>
                  </div>
                  <div class="f24-conferma">
                    <input :id="`f24-verificato-${scIdx}`" v-model="f24Verificati[scIdx]" type="checkbox" class="checkbox-app" />
                    <label :for="`f24-verificato-${scIdx}`">Ho verificato gli importi</label>
                  </div>
                  <div class="gruppo-pulsanti f24-scarica">
                    <button
                      type="button" class="btn btn-blue f24-dl-btn" :disabled="!f24Verificati[scIdx]"
                      :title="f24Verificati[scIdx] ? '' : 'Spunta «Ho verificato gli importi» per scaricare il modello'"
                      @click="scaricaF24(scIdx)"
                    >
                      Scarica F24 (precompilato)
                    </button>
                    <button
                      type="button" class="btn btn-blue f24-dl-btn" :disabled="!haMaggiorazione(sc) || !f24Verificati[scIdx]"
                      :title="!haMaggiorazione(sc) ? SENZA_MAGGIORAZIONE : f24Verificati[scIdx] ? '' : 'Spunta «Ho verificato gli importi» per scaricare il modello'"
                      :aria-describedby="haMaggiorazione(sc) ? undefined : `f24-senza-magg-${scIdx}`"
                      @click="scaricaF24(scIdx, true)"
                    >
                      Scarica F24 con maggiorazione
                    </button>
                  </div>
                  <p v-if="!haMaggiorazione(sc)" :id="`f24-senza-magg-${scIdx}`" class="riga-descrizione">{{ SENZA_MAGGIORAZIONE }}.</p>
                </div>
              </div>
            </div>
          </div>

          <!-- Crediti -->
          <div v-if="versamentiStimati.crediti?.length" class="f24-crediti">
            <div class="titolo-blocco">Crediti</div>
            <div v-for="c in versamentiStimati.crediti" :key="`${c.sezione}-${c.descrizione}`" class="note-legal">
              {{ c.descrizione }}: {{ formattaEuro(c.importo) }}
            </div>
          </div>

          <!-- Avvisi -->
          <p v-if="versamentiStimati.avvisi?.length" class="note-legal stacco">
            <span v-for="a in versamentiStimati.avvisi" :key="a" class="riga-avviso">⚠ {{ a }}</span>
          </p>

          <p class="nota-piede">
            Regole {{ versamentiStimati.regole?.anno }}
            · verificate il {{ versamentiStimati.regole?.verificatoIl?.slice(0,10) || '—' }}
            · {{ versamentiStimati.regole?.confermatoIl ? `confermate il ${versamentiStimati.regole.confermatoIl.slice(0,10)}` : 'non ancora confermate' }}
            · <a href="#" @click.prevent="vaiARegole">fonti</a>.
            Importi calcolati automaticamente — <u>verificare con il commercialista prima di pagare</u>.
          </p>
        </template>
      </div>
    </div>

    <!-- Card bollo trimestrale (FP-025) -->
    <div class="card">
      <div class="card-head">
        <span class="card-head-titolo"><h2>Bollo trimestrale</h2></span>
      </div>
      <div class="card-body">
        <p v-if="erroreBollo" class="avviso-riga avviso-warn" role="alert">{{ erroreBollo }}</p>
        <div v-else-if="!bolloTrimestrale" class="note-legal">Caricamento…</div>
        <template v-else>
          <p v-if="erroreSegnaBollo" class="avviso-riga avviso-warn" role="alert">{{ erroreSegnaBollo }}</p>
          <div v-if="!scadenzeDelBollo.length" class="note-legal">Nessun bollo da versare nell'anno {{ anno }}.</div>
          <template v-else>
            <div v-for="g in scadenzeDelBollo" :key="g.chiave" class="bollo-scadenza">
              <div class="titolo-scadenza titolo-blocco">Scadenza {{ formattaData(g.data) }}</div>
              <div v-for="q in g.quote" :key="q.trimestre" class="bollo-quota">
                <div class="bollo-riga">
                  <span class="forte">{{ NOMI_TRIM[q.trimestre] }} trim. {{ q.anno }}</span>
                  <span class="bollo-importo">{{ formattaEuro(q.importo) }}</span>
                  <span class="badge-fonte">cod. {{ q.codice }}</span>
                </div>
                <p class="riga-descrizione">{{ statoQuota(q) }}</p>
                <div class="gruppo-pulsanti">
                  <button type="button" class="btn btn-ok" :disabled="salvandoBollo || !(q.residuo > 0)"
                    :title="q.residuo > 0 ? '' : 'Niente da segnare: il trimestre risulta già pagato'"
                    :aria-label="`Segna come pagato il ${NOMI_TRIM[q.trimestre]} trimestre ${q.anno}`"
                    @click="segnaPagato(q)">Segna come pagato</button>
                  <button type="button" class="btn btn-warn" :disabled="salvandoBollo || !q.pagatoIl"
                    :title="q.pagatoIl ? '' : 'Si attiva dopo aver segnato il trimestre come pagato'"
                    :aria-label="`Annulla il pagamento del ${NOMI_TRIM[q.trimestre]} trimestre ${q.anno}`"
                    @click="annullaPagato(q)">Annulla pagato</button>
                </div>
              </div>
              <div class="bollo-riga">
                <button type="button" class="btn btn-blue" :disabled="!(g.daVersare > 0)" @click="scaricaF24Bollo(g)">Scarica F24</button>
                <span class="riga-descrizione">{{ g.daVersare > 0 ? `Da versare: ${formattaEuro(g.daVersare)}` : 'Tutto pagato: nessun F24 da scaricare.' }}</span>
              </div>
            </div>
            <p v-if="conRinvio" class="note-legal stacco-breve">
              ⓘ Importi sotto 5.000 € rinviati alla scadenza successiva, ognuno col suo codice tributo (guida AdE bollo FE, giugno 2026).
            </p>
          </template>
          <p class="nota-piede">{{ bolloTrimestrale.nota }}</p>
        </template>
      </div>
    </div>

    <!-- Card crediti fiscali compensabili (FP-016) -->
    <div class="card card-intera">
      <div class="card-head">
        <span class="card-head-titolo"><h2>Crediti compensabili F24</h2></span>
      </div>
      <div class="card-body">
        <p class="note-legal sotto-md">
          Crediti fiscali da usare in compensazione nell'F24 (es. imposta sostitutiva pagata in eccesso).
          I crediti non modificano la stima né gli F24 creati dall'app: vanno riportati a mano nel modello, da presentare con i servizi telematici dell'Agenzia.
        </p>

        <p v-if="erroreCrediti && !mostraFormCredito" class="note-legal errore sotto-sm">{{ erroreCrediti }}</p>

        <template v-if="creditiResidui.length">
          <table class="data-table tabella-crediti">
            <thead><tr><th>Codice</th><th>Anno</th><th>Importo</th><th>Usato</th><th>Residuo</th><th>Dal</th><th></th></tr></thead>
            <tbody>
              <tr v-for="c in creditiResidui" :key="c.id" :class="{ 'non-disponibile': !c.disponibile }">
                <td>{{ c.codice }}<span v-if="c.tipoCompensazione === 'verticale'" class="badge-fonte accanto" title="Compensazione verticale — esente dal limite 5.000 €">vert.</span></td>
                <td>{{ c.annoRiferimento ?? '—' }}</td>
                <td>{{ formattaEuro(c.importo) }}</td>
                <td>{{ formattaEuro(c.usato) }}</td>
                <td class="forte">{{ formattaEuro(c.residuo) }}</td>
                <td>{{ c.utilizzabileDal ?? 'subito' }}<span v-if="!c.disponibile" class="badge-fonte in-attesa in-attenzione">in attesa</span></td>
                <td>
                  <button
                    class="btn-icon" title="Elimina credito" aria-label="Elimina credito"
                    :disabled="eliminandoCredito === c.id"
                    @click="eliminaCreditoF24(c.id)"
                  >✕</button>
                </td>
              </tr>
            </tbody>
          </table>
        </template>
        <p v-else-if="erroreElencoCrediti" class="avviso-riga avviso-warn" role="alert">Crediti non disponibili: {{ erroreElencoCrediti }}</p>
        <p v-else class="note-legal sotto-xl">Nessun credito registrato.</p>

        <div class="gruppo-pulsanti azioni-crediti">
          <button type="button" class="btn btn-ok" :aria-expanded="mostraFormCredito" @click="erroreCrediti = ''; mostraFormCredito = true">Aggiungi credito</button>
          <button type="button" class="btn btn-ai" :disabled="suggerimentoInCorso || !creditiResidui.length" :title="creditiResidui.length ? '' : 'Registra almeno un credito per ottenere il suggerimento'" @click="suggerisciOrdineCrediti()">{{ suggerimentoInCorso ? '…' : 'Suggerisci ordine con AI' }}</button>
        </div>


        <p v-if="!creditiResidui.length && !erroreElencoCrediti" class="note-legal sotto-xl">Registra almeno un credito per ottenere il suggerimento AI.</p>
        <div v-if="suggerimentoCrediti" class="note-legal sotto-xl testo-a-capo">{{ suggerimentoCrediti }}</div>

        <p class="nota-piede stacco">
          Compensazione orizzontale &gt; 5.000 € richiede visto di conformità (DL 124/2019 art. 3).
          Compensazione verticale (stesso codice tributo) esente dal limite (Ris. AdE 110/E/2019).
          F24 a saldo zero: solo via telematica (Entratel/F24 web).
        </p>
      </div>
    </div>

    <!-- Card prospetto dichiarazione redditi (K3) -->
    <div class="card card-intera">
      <div class="card-head">
        <span class="card-head-titolo"><h2>Prospetto dichiarazione redditi</h2></span>
      </div>
      <div class="card-body">
        <p v-if="erroreProspetto" class="avviso-riga avviso-warn" role="alert">{{ erroreProspetto }}</p>
        <p v-else-if="!prospettoDichiarazione" class="note-legal">Caricamento…</p>
        <template v-else>
          <ProspettoDichiarazione :prospetto="prospettoDichiarazione" />
          <p v-if="prospettoDichiarazione.avvisi.length" class="note-legal stacco">
            <span v-for="a in prospettoDichiarazione.avvisi" :key="a" class="riga-avviso" :class="{ 'da-controllare': a.startsWith('(*)') }">{{ a.startsWith('(*)') ? '' : '⚠ ' }}{{ a }}</span>
          </p>
          <div class="azioni-fine">
            <a class="btn btn-blue" :href="api.urlProspettoDichiarazionePdf(anno)" target="_blank" rel="noopener">Scarica PDF quadro LM</a>
          </div>
          <p class="nota-piede">
            Clicca una casella per copiarne il valore. Importi in euro interi come da modello; le caselle evidenziate con (*) vanno controllate e compilate a mano.
            Righi verificati sul modello {{ prospettoDichiarazione.modello }}
            · <a href="#" @click.prevent="vaiARegole">fonti</a>.
            Importi calcolati automaticamente — <u>verificare con il commercialista prima di compilare la dichiarazione</u>.
          </p>
        </template>
      </div>
    </div>
  </div>

    <ModuloPopup v-if="mostraFormCredito" come-form titolo="Aggiungi credito" descrizione="Credito F24 da usare in compensazione." @invia="aggiungiCreditoF24" @chiudi="chiudiFormCredito">
      <div class="grid-credito">
        <div class="field">
          <label>Sezione</label>
          <SelectField titolo="Sezione del credito" descrizione="Erario o INPS" v-model="nuovoCredito.sezione">
            <option value="erario">Erario</option>
            <option value="inps">INPS</option>
          </SelectField>
        </div>
        <div class="field"><label>Codice tributo</label><input type="text" v-model="nuovoCredito.codice" placeholder="es. 1792" required></div>
        <div class="field"><label>Anno rif.</label><input type="number" v-model.number="nuovoCredito.annoRiferimento"></div>
        <div class="field"><label>Importo (€)</label><input type="number" step="0.01" min="0.01" v-model.number="nuovoCredito.importo" required></div>
        <div class="field full"><label>Disponibile dal</label><DateField v-model="nuovoCredito.utilizzabileDal" titolo="Disponibile dal" descrizione="Da quando il credito è utilizzabile in compensazione" /></div>
        <div class="field full"><label>Descrizione</label><input type="text" v-model="nuovoCredito.descrizione" placeholder="es. Saldo 2024 a credito"></div>
      </div>
      <p v-if="erroreCrediti" class="note-legal errore" role="alert">{{ erroreCrediti }}</p>
      <template #azioni>
        <button type="submit" class="btn btn-ok">Aggiungi</button>
        <button type="button" class="btn btn-warn" @click="chiudiFormCredito">Annulla</button>
      </template>
    </ModuloPopup>
</template>

<style scoped>
.azioni-crediti { margin-bottom: var(--gap-card); }
.nota-piede { margin-top: auto; padding-top: var(--gap-md); font-size: var(--font-size-2xs); color: var(--muted); }
.input-incasso { border: 1px solid var(--line); border-radius: var(--radius-sm); padding: 4px 8px; font-size: var(--font-size-xs); background: var(--ground); color: var(--ink); font-family: inherit; }
.avviso-riga { margin-top: var(--gap-sm); font-size: var(--font-size-2xs); padding: 6px 10px; border-radius: var(--radius-sm); }
.avviso-warn { background: var(--warn-bg); color: var(--warn); font-weight: 600; }
.avviso-info { background: var(--ground); border: 1px solid var(--line); color: var(--ink-soft); }
.badge-fonte { font-size: var(--font-size-2xs); font-weight: 600; text-transform: uppercase; letter-spacing: .04em; color: var(--muted); background: var(--ground); border: 1px solid var(--line); border-radius: var(--radius-pill); padding: 3px 9px; cursor: help; }
.card-intera { grid-column: 1 / -1; }
.card-head-titolo { display: flex; align-items: center; gap: var(--gap-sm); }

/* F24 timeline (card versamenti stimati) */
.f24-rate-row { display: flex; align-items: center; gap: var(--gap-md); flex-wrap: wrap; margin-bottom: 20px; }
.f24-rate-label { font-size: var(--font-size-xs); color: var(--ink-soft); }
.f24-saving { font-size: var(--font-size-xs); color: var(--muted); }

.f24-timeline { position: relative; }
.f24-timeline::before {
  content: '';
  position: absolute;
  left: 11px;
  top: 12px;
  bottom: 12px;
  width: 2px;
  background: var(--line);
  border-radius: 1px;
}
.f24-tl-item { position: relative; padding-left: 36px; margin-bottom: 14px; }
.f24-tl-item:last-child { margin-bottom: 0; }

.f24-tl-dot {
  position: absolute;
  left: 4px;
  top: 11px;
  width: 16px;
  height: 16px;
  border-radius: var(--radius-circle);
  border: 2.5px solid var(--card);
  background: var(--accent);
  z-index: 1;
}
.f24-tl-dot.nov { background: var(--info); }

.f24-tl-card {
  background: var(--ground);
  border: 1px solid var(--line);
  border-radius: var(--radius-md);
  overflow: hidden;
}
.f24-tl-head {
  padding: 10px 14px;
  display: flex;
  align-items: center;
  gap: var(--gap-sm);
  cursor: pointer;
  user-select: none;
  flex-wrap: wrap;
}
.f24-tl-head:hover { background: color-mix(in srgb, var(--accent) 5%, var(--ground)); }
.f24-tl-head:focus-visible { outline: 2px solid var(--accent); outline-offset: -2px; border-radius: var(--radius-md); }

.f24-tl-data { font-weight: 600; font-size: var(--font-size-base); flex: 1; min-width: 120px; }
.f24-tl-totale { font-size: var(--font-size-base); font-weight: 700; font-variant-numeric: tabular-nums; }
.f24-tl-magg { font-size: var(--font-size-2xs); color: var(--ink-faint); font-variant-numeric: tabular-nums; }
.f24-tl-caret { font-size: var(--font-size-2xs); color: var(--ink-faint); transition: transform .2s; flex-shrink: 0; }
.f24-tl-card.open .f24-tl-caret { transform: rotate(90deg); }

.f24-tl-badge {
  font-size: var(--font-size-2xs);
  font-weight: 600;
  padding: 2px 6px;
  border-radius: var(--radius-sm);
  letter-spacing: .02em;
  flex-shrink: 0;
}
.f24-badge-saldo { background: color-mix(in srgb, var(--accent) 15%, transparent); color: var(--accent-text); }
.f24-badge-nov { background: color-mix(in srgb, var(--info) 15%, transparent); color: var(--info); }

.f24-tl-body { display: none; padding: 0 14px 12px; }
.f24-tl-card.open .f24-tl-body { display: block; }

.f24-table { font-size: var(--font-size-sm); }
.f24-table th { font-size: var(--font-size-2xs); font-weight: 600; letter-spacing: .05em; text-transform: uppercase; color: var(--ink-faint); padding: 3px 4px 6px; border-bottom: 1px solid var(--line); }
.f24-table td { padding: 5px 4px; color: var(--ink-soft); border-bottom: 1px solid color-mix(in srgb, var(--line) 50%, transparent); font-variant-numeric: tabular-nums; }
.f24-table tr:last-child td { border-bottom: none; }
.f24-mono { font-family: var(--font-mono, monospace); font-size: var(--font-size-xs); color: var(--ink); }
.f24-riga-interessi td { color: var(--ink-faint); font-style: italic; }
.f24-table tfoot td { padding-top: 7px; border-top: 2px solid var(--line); }
.f24-magg-row td { font-size: var(--font-size-xs); color: var(--ink-faint); }

.f24-scarica { margin-top: var(--gap-md); }
.f24-dl-btn { font-size: var(--font-size-xs); padding-inline: var(--gap-sm); } /* l'etichetta più lunga sta su una riga nella colonna del gruppo */
.f24-dl-btn:disabled { opacity: .5; cursor: not-allowed; }
.f24-conferma { display: flex; align-items: center; gap: var(--gap-sm); margin-top: var(--gap-md); font-size: var(--font-size-base); }

.scorri-x { overflow-x: auto; }
.f24-table .num { text-align: right; font-variant-numeric: tabular-nums; }
.forte { font-weight: 600; }
.f24-table .totale { font-weight: 700; }
.f24-crediti { margin-top: var(--gap-md); }
.titolo-blocco { font-weight: 600; margin-bottom: var(--gap-xs); }
.riga-avviso { display: block; }
.riga-avviso.da-controllare { color: var(--warn); font-weight: 600; }
.bollo-scadenza { margin-bottom: var(--gap-xl); }
.bollo-quota { margin-bottom: var(--gap-lg); }
.bollo-quota .gruppo-pulsanti { margin-top: var(--gap-sm); }
.bollo-riga { display: flex; align-items: center; gap: var(--gap-lg); flex-wrap: wrap; }
.bollo-importo { font-size: var(--font-size-importo); font-weight: 700; }
.note-legal.stacco, .nota-piede.stacco { margin-top: var(--gap-lg); }
.note-legal.stacco-breve { margin-top: var(--gap-xsm); }
.note-legal.sotto-sm { margin-bottom: var(--gap-sm); }
.note-legal.sotto-md { margin-bottom: var(--gap-md); }
.note-legal.sotto-xl { margin-bottom: var(--gap-xl); }
.note-legal.errore { color: var(--danger); }
.testo-a-capo { white-space: pre-wrap; }
.tabella-crediti { margin-bottom: var(--gap-xl); }
.non-disponibile { opacity: var(--opacita-secondaria); }
.badge-fonte.in-attenzione { color: var(--warn); }
.badge-fonte.accanto { margin-left: var(--gap-xs); }
.badge-fonte.in-attesa { display: table; margin-top: var(--gap-xs); }
.azioni-fine { display: flex; justify-content: flex-end; margin-top: var(--gap-lg); }
</style>

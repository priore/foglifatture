<script setup>
import AiutoTermine from '../common/AiutoTermine.vue';
import SelectField from '../common/SelectField.vue';
import ListaPopup from '../common/ListaPopup.vue';
import { avvisa } from '../../composables/useConferma.js';
import { capacita } from '../../composables/useCapacita.js';
import DateField from '../common/DateField.vue';
// Anagrafica fornitore, regime forfettario, INPS, bollo e dati di pagamento in un'unica pagina (card per
// categoria): sono lo stesso soggetto fiscale, l'utente li compila/verifica insieme invece che in step separati.
import { ref, onMounted, computed, watch } from 'vue';
import { useRoute } from 'vue-router';
import LogoUpload from './LogoUpload.vue';
import TabbarPassi from '../common/TabbarPassi.vue';
import { pivaValida, codiceFiscaleValido } from '../../composables/useValidazioneFiscale.js';
import { api } from '../../services/api.js';
import { renderMarkdown } from '../../composables/useMarkdown.js';

const props = defineProps({
  modelValue: { type: Object, required: true }, // config.fornitore
  forfettario: { type: Object, required: true }, // config.forfettario
  fatturazione: { type: Object, required: true }, // config.fatturazione: bollo e dati di pagamento
  walletBtc: { type: Array, required: true }, // config.walletBtc: [{ etichetta, indirizzo }]
  indirizziNoti: { type: Array, default: () => [] }, // config.indirizziNoti: [{ indirizzo, etichetta, categoria }]
  importBtc: { type: Object, required: true }, // config.importBtc: import automatico transazioni (FP-014)
});
// Indirizzo di default proposto negli incassi BTC:
// un solo indirizzo principale, gestito qui come primo elemento dell'array.
function aggiungiWalletBtc() {
  props.walletBtc.push({ etichetta: '', indirizzo: '' });
}
function rimuoviWalletBtc(indice) {
  props.walletBtc.splice(indice, 1);
}

// Tab: il salvataggio resta unico (pulsante Salva del wizard), le card restano tutte nel DOM (v-show).
const TABS = ['Anagrafica', 'Fiscale', 'Fatturazione'];
// Nelle shell compatte le schede sono la tabbar scorrevole (TabbarPassi); `?sub=` resta come link diretto a una scheda.
const route = useRoute();
const tabAttivo = ref(TABS.includes(route.query.sub) ? route.query.sub : TABS[0]);
watch(() => route.query.sub, (sub) => { if (TABS.includes(sub)) tabAttivo.value = sub; });

const partitaIvaOk = computed(() => pivaValida(props.modelValue.partitaIva));
const codiceFiscaleOk = computed(() => codiceFiscaleValido(props.modelValue.codiceFiscale));

const annoCorrente = new Date().getFullYear();
const codici = ref([]);
const aggiornando = ref(false);
const messaggioAggiorna = ref('');
const spiegaRequisitiInCorso = ref(false);
const popupAI = ref(null); // { titolo, testo }

// Codice sede INPS (J.1): elenco ufficiale AdE in popup con ricerca testuale.
const sedi = ref([]);
const popupSedi = ref(false);
const sedeAttuale = computed(() => sedi.value.find((s) => s.codice === props.forfettario.codiceSedeInps));
const vociSedi = computed(() => sedi.value.map((x) => ({ value: x.codice, label: `${x.codice} — ${x.nome}` })));
const erroreSedi = ref('');
async function apriPopupSedi() {
  erroreSedi.value = '';
  if (!sedi.value.length) {
    try {
      const elenco = await api.sediInps();
      if (!Array.isArray(elenco?.sedi)) throw new Error('risposta non valida');
      sedi.value = elenco.sedi;
    } catch (err) {
      erroreSedi.value = `Elenco sedi non disponibile: ${err.message}`;
    }
  }
  if (erroreSedi.value) { await avvisa(erroreSedi.value, { titolo: 'Codice sede INPS' }); return; }
  popupSedi.value = true;
}
function scegliSede(codice) {
  props.forfettario.codiceSedeInps = codice;
  popupSedi.value = false;
}

// Se le regole fiscali dell'anno indicano la soglia, vale quella: il campo la mostra senza modificare il valore salvato.
const sogliaRegole = ref(null);
onMounted(() => {
  api.regoleFiscaliAnno(annoCorrente).then((r) => { sogliaRegole.value = r?.forfettario?.sogliaAnnua ?? null; }).catch(() => {});
});

onMounted(async () => {
  codici.value = await api.settoriAteco();
});

async function aggiornaElencoAteco() {
  aggiornando.value = true;
  messaggioAggiorna.value = '';
  try {
    const risultato = await api.aggiornaSettoriAteco();
    codici.value = await api.settoriAteco();
    messaggioAggiorna.value = `Elenco aggiornato (${risultato.numero} codici)`;
  } catch (err) {
    messaggioAggiorna.value = `Errore: ${err.message}`;
  } finally {
    aggiornando.value = false;
  }
}

// Aliquota agevolata: eligibile solo se dataInizioAttivita è impostata e l'attività
// è nei primi 5 anni solari (anno inizio incluso). Fuori da questa finestra il flag
// non ha alcun effetto fiscale, quindi viene disabilitato e azzerato.
const requisitiEligibili = computed(() => {
  const d = props.forfettario.dataInizioAttivita;
  if (!d) return false;
  const annoInizio = new Date(d).getFullYear();
  return (annoCorrente - annoInizio) < 5;
});

watch(requisitiEligibili, (ok) => {
  if (!ok) props.forfettario.requisitiAliquotaRidotta = false;
});

async function spiegaRequisitiConAI() {
  spiegaRequisitiInCorso.value = true;
  try {
    const r = await api.spiegaRequisitiAliquotaRidotta();
    popupAI.value = { titolo: 'Requisiti aliquota 5% — Spiegazione AI', testo: r.spiegazione };
  } catch (err) {
    popupAI.value = { titolo: 'Spiegazione AI', testo: err.message };
  } finally {
    spiegaRequisitiInCorso.value = false;
  }
}

function selezionaCodice(codice) {
  const c = codici.value.find((x) => x.codice === codice);
  if (!c) return;
  props.forfettario.codiceAteco = c.codice;
  props.forfettario.settoreAteco = c.settore;
  props.forfettario.coefficenteRedditivita = c.coefficente;
}
</script>

<template>
  <div class="tab-toggle wizard-sub" role="tablist">
    <button v-for="t in TABS" :key="t" type="button" role="tab" :aria-selected="tabAttivo === t" :class="tabAttivo === t ? 'btn btn-primary' : 'btn btn-ghost'" @click="tabAttivo = t">{{ t }}</button>
  </div>
  <TabbarPassi class="solo-compatto tabbar-compatta" :passi="TABS" :model-value="TABS.indexOf(tabAttivo)" @update:model-value="tabAttivo = TABS[$event]" />
  <div class="tab-pannello" v-show="tabAttivo === 'Anagrafica'">
    <div class="card" style="margin-bottom:0">
      <div class="card-body">
        <div class="form-grid">
          <div class="field full"><LogoUpload v-model="modelValue.logoDataUrl" etichetta="Logo per le fatture (PDF)" /></div>
          <div class="field"><label>Denominazione / Nome e cognome</label><input v-model="modelValue.denominazione"></div>
          <div class="field">
            <label>Partita IVA</label>
            <input v-model="modelValue.partitaIva" :class="{ 'campo-non-valido': !partitaIvaOk }" placeholder="11 cifre">
            <small v-if="!partitaIvaOk" class="nota-errore">Deve essere di 11 cifre numeriche.</small>
          </div>
          <div class="field">
            <label>Codice Fiscale</label>
            <input v-model="modelValue.codiceFiscale" :class="{ 'campo-non-valido': !codiceFiscaleOk }" placeholder="16 caratteri, o P.IVA se società">
            <small v-if="!codiceFiscaleOk" class="nota-errore">16 caratteri (persona fisica) oppure uguale alla Partita IVA (società).</small>
          </div>
          <div class="field"><label>Regime fiscale<AiutoTermine termine="regimeForfettario" /></label><input v-model="modelValue.regimeFiscale" disabled title="Forfettario: RF19"></div>
          <div class="field"><label>Indirizzo</label><input v-model="modelValue.indirizzo"></div>
          <div class="field"><label>Numero civico</label><input v-model="modelValue.numeroCivico"></div>
          <div class="field"><label>CAP</label><input v-model="modelValue.cap"></div>
          <div class="field"><label>Comune</label><input v-model="modelValue.comune"></div>
          <div class="field"><label>Provincia</label><input v-model="modelValue.provincia" maxlength="2" style="text-transform:uppercase"></div>
          <div class="field full">
            <div style="display:flex;align-items:center;gap:8px">
              <input id="iscritto-vies" type="checkbox" v-model="modelValue.iscrittoVies" class="checkbox-app">
              <label for="iscritto-vies" style="margin:0">Iscritto al VIES (necessario per fatturare con inversione contabile ad aziende UE)</label>
            </div>
            <small class="note-legal" style="margin-top:4px">L'iscrizione al VIES consente di applicare la non imponibilità IVA (art. 7-ter DPR 633/72; dal 2027 art. 17 D.Lgs. 10/2026) alle prestazioni verso aziende UE. Senza iscrizione compare un avviso in bozza fattura ma non viene bloccata l'emissione.</small>
          </div>
        </div>
      </div>
    </div>

  </div>
  <div class="tab-pannello" v-show="tabAttivo === 'Fiscale'">
    <div class="card" style="margin-bottom:0">
      <div class="card-head"><h2>Regime forfettario</h2></div>
      <div class="card-body">
        <div class="form-grid">
          <div class="field">
            <label for="soglia-annua">Soglia fatturato annuo (€)</label>
            <input v-if="sogliaRegole === null" id="soglia-annua" type="number" step="1" min="1" v-model.number="forfettario.sogliaAnnua">
            <template v-else>
              <input id="soglia-annua" type="number" :value="sogliaRegole" disabled aria-describedby="soglia-annua-nota">
              <small id="soglia-annua-nota" class="note-legal" style="margin-top:var(--gap-xs)">Valore in vigore per il {{ annoCorrente }}, dalle regole fiscali dell'anno. Per un limite più basso usa «Limite personale di sicurezza».</small>
            </template>
          </div>
          <div class="field">
            <label>Limite personale di sicurezza (€)</label>
            <input type="number" step="1" min="0" v-model.number="forfettario.limitePersonale" placeholder="0 = disabilitato">
            <small class="note-legal" style="margin-top:4px">Soglia personale opzionale (es. 80.000 €): superarla richiede conferma prima di generare la fattura. Indipendente dalla soglia di legge.</small>
          </div>
          <div class="field"><label>Data inizio attività</label><DateField v-model="forfettario.dataInizioAttivita" titolo="Data inizio attività" descrizione="Data di apertura della partita IVA" /></div>
          <div class="field field-full" style="position:relative">
            <label style="display:flex;align-items:center;gap:8px">
              Attività (codice ATECO)
              <button
                type="button"
                class="btn-icon"
                title="Aggiorna elenco codici ATECO e coefficienti da Gemini"
                aria-label="Aggiorna elenco codici ATECO e coefficienti da Gemini"
                :disabled="aggiornando"
                @click="aggiornaElencoAteco"
              >{{ aggiornando ? '…' : '⟳' }}</button>
              <AiutoTermine termine="ateco" />
              <span v-if="messaggioAggiorna" class="badge-mono" style="font-weight:normal">{{ messaggioAggiorna }}</span>
            </label>
            <SelectField
              titolo="Codice ATECO" descrizione="Cerca per codice, descrizione o settore (anche sotto-codici es. 62.20.10)"
              :model-value="forfettario.codiceAteco" @change="selezionaCodice"
            >
              <option v-if="forfettario.codiceAteco && !codici.some((c) => c.codice === forfettario.codiceAteco)" :value="forfettario.codiceAteco">{{ forfettario.codiceAteco }}</option>
              <option v-for="c in codici" :key="c.codice" :value="c.codice">{{ c.codice }} — {{ c.descrizione }} · {{ c.settore }} · {{ c.coefficente }}%</option>
            </SelectField>
          </div>
          <div class="field"><label>Settore</label><input type="text" v-model="forfettario.settoreAteco" readonly></div>
          <div class="field"><label>Coefficiente di redditività (%)</label><input type="number" step="1" min="0" max="100" v-model.number="forfettario.coefficenteRedditivita">
            <small class="note-legal" style="margin-top:6px">Si auto-compila selezionando il codice ATECO, ma resta modificabile.</small>
          </div>
          <div class="field full">
            <div style="display:flex;align-items:center;gap:8px">
              <input id="altre-attivita-coefficiente" type="checkbox" v-model="forfettario.altreAttivitaCoefficienteDiverso" class="checkbox-app">
              <label for="altre-attivita-coefficiente" style="margin:0">Ho altre attività con coefficiente di redditività diverso</label>
            </div>
            <small class="note-legal" style="margin-top:6px;display:block">L'app applica a tutti i ricavi il coefficiente indicato sopra, senza distinguere le attività: reddito, imposta e acconti stimati non tengono conto degli altri coefficienti.</small>
          </div>
          <div class="field full">
            <div class="checkbox-row">
              <div class="field" style="margin:0">
                <div style="display:flex;align-items:center;gap:8px">
                  <input id="requisiti-aliquota-ridotta" type="checkbox" v-model="forfettario.requisitiAliquotaRidotta" class="checkbox-app" :disabled="!requisitiEligibili">
                  <label for="requisiti-aliquota-ridotta" style="margin:0" :style="!requisitiEligibili ? 'opacity:.45' : ''">Ho i requisiti per l'aliquota agevolata del 5%</label>
                </div>
                <small v-if="!requisitiEligibili" class="note-legal" style="margin-top:6px">
                  {{ forfettario.dataInizioAttivita ? 'Attività avviata da più di 5 anni: aliquota ordinaria 15% applicata.' : 'Inserisci la data di inizio attività per verificare l\'eligibilità.' }}
                </small>
                <small class="note-legal" style="margin-top:6px;display:block">L. 190/2014 art. 1 c. 65 (dal 1/1/2027: D.Lgs. 117/2026 art. 235 c. 2): nessuna attività d'impresa o professionale nei 3 anni precedenti e l'attività non prosegue un lavoro dipendente. Se non spuntato, l'imposta stimata usa il 15% (scelta prudente).</small>
                <div style="display:flex;justify-content:flex-end;margin-top:6px">
                  <button type="button" class="btn-ai" :disabled="spiegaRequisitiInCorso" @click="spiegaRequisitiConAI">{{ spiegaRequisitiInCorso ? '…' : 'Spiega con AI' }}</button>
                </div>
              </div>
              <div class="field" style="margin:0">
                <div style="display:flex;align-items:center;gap:8px">
                  <input id="soggetto-isa" type="checkbox" v-model="forfettario.soggettoIsa" class="checkbox-app">
                  <label for="soggetto-isa" style="margin:0">Soggetto a ISA (indici sintetici di affidabilità)</label>
                </div>
                <small class="note-legal" style="margin-top:6px">DPR 435/2001 art. 17 c. 3: gli acconti sono versati in due rate uguali (50% + 50%). Deselezionare solo se il proprio codice ATECO non ha ISA approvato (40% + 60%). Quasi tutti i forfettari hanno ISA.</small>
              </div>
            </div>
          </div>
        </div>
      </div>
    </div>

    <div class="card" style="margin-bottom:0">
      <div class="card-head"><h2>INPS</h2></div>
      <div class="card-body">
        <div class="form-grid">
          <div class="field">
            <label for="gestione-previdenziale">Gestione previdenziale</label>
            <SelectField titolo="Gestione previdenziale" descrizione="Cassa previdenziale per stimare i contributi INPS" id="gestione-previdenziale" v-model="forfettario.gestionePrevidenziale">
              <option value="">Non configurata (INPS non stimato)</option>
              <option value="gestioneSeparata">INPS gestione separata</option>
              <option value="altra">Altra (artigiani/commercianti/cassa professionale — non stimata)</option>
            </SelectField>
            <small class="note-legal" style="margin-top:6px">Necessaria per stimare i contributi INPS nelle scadenze F24. Per i liberi professionisti senza altra copertura obbligatoria si applica la gestione separata INPS (aliquota 26,07%).</small>
          </div>
          <div class="field" v-if="forfettario.gestionePrevidenziale === 'gestioneSeparata'">
            <label for="codice-sede-inps">Codice sede INPS</label>
            <div style="display:flex;gap:6px">
              <input id="codice-sede-inps" type="text" readonly style="flex:1"
                :value="forfettario.codiceSedeInps ? `${forfettario.codiceSedeInps}${sedeAttuale ? ' — ' + sedeAttuale.nome : ''}` : ''"
                placeholder="Non selezionato" @click="apriPopupSedi">
              <button type="button" class="btn btn-blue" @click="apriPopupSedi">Scegli…</button>
            </div>
            <small class="note-legal" style="margin-top:6px">Sede INPS della tua posizione contributiva: viene scritta nella sezione INPS dell'F24. Elenco ufficiale Agenzia delle Entrate.</small>
          </div>
          <div class="field" v-if="forfettario.gestionePrevidenziale === 'gestioneSeparata'">
            <div style="display:flex;align-items:center;gap:8px">
              <input id="altra-copertura-previdenziale" type="checkbox" v-model="forfettario.altraCoperturaPrevidenziale" class="checkbox-app">
              <label for="altra-copertura-previdenziale" style="margin:0">Pensionato o iscritto ad altra previdenza obbligatoria (aliquota GS ridotta 24%)</label>
            </div>
            <small class="note-legal" style="margin-top:6px">Circ. INPS 62/2026 §2.1: chi ha un'altra copertura previdenziale obbligatoria paga il 24% invece del 26,07%.</small>
          </div>
          <div class="field">
            <div style="display:flex;align-items:center;gap:8px">
              <input id="rivalsa-inps" type="checkbox" v-model="forfettario.rivalsaInps" class="checkbox-app">
              <label for="rivalsa-inps" style="margin:0">Rivalsa INPS 4% addebitata al cliente</label>
            </div>
            <small class="note-legal" style="margin-top:6px">L. 662/96 art. 1 c. 212: aggiunge in fattura il 4% del compenso a carico del cliente. Facoltativa, da concordare. Il 4% conta come ricavo ai fini della soglia. Concorre anche al totale del documento ai fini dell'imposta di bollo (€ 2 sopra 77,47 €). Disabilitabile per singolo cliente nelle impostazioni clienti.</small>
          </div>
        </div>
      </div>
    </div>

  </div>
  <div class="tab-pannello" v-show="tabAttivo === 'Fatturazione'">
    <div class="card" style="margin-bottom:0">
      <div class="card-head"><h2>Bollo virtuale</h2></div>
      <div class="card-body">
        <div class="form-grid">
          <div class="field"><label>Soglia bollo virtuale (€)</label><input type="number" step="0.01" v-model.number="fatturazione.sogliaBolloVirtuale"></div>
          <div class="field"><label>Importo bollo (€)</label><input type="number" step="0.01" v-model.number="fatturazione.importoBollo"></div>
        </div>
      </div>
    </div>

    <div class="card" style="margin-bottom:0">
      <div class="card-head"><h2>Dati di pagamento in fattura</h2></div>
      <div class="card-body">
        <p class="note-legal">Se l'IBAN è compilato, ogni nuova fattura riporta modalità, IBAN e scadenza (blocco DatiPagamento). Vuoto = nessun dato di pagamento in XML.</p>
        <div class="form-grid">
          <div class="field"><label>IBAN</label><input type="text" v-model="fatturazione.iban" placeholder="IT60 X054 2811 1010 0000 0123 456"></div>
          <div class="field"><label>Intestatario conto</label><input type="text" v-model="fatturazione.intestatario"></div>
          <div class="field"><label>Istituto finanziario (facoltativo)</label><input type="text" v-model="fatturazione.istitutoFinanziario"></div>
          <div class="field"><label>Modalità predefinita</label>
            <SelectField titolo="Modalità di pagamento predefinita" descrizione="Usata nelle fatture se il cliente non ne ha una propria" v-model="fatturazione.modalitaDefault">
              <option value="MP05">Bonifico</option>
              <option value="MP19">Addebito diretto SEPA</option>
              <option value="MP08">Carta di pagamento</option>
              <option value="MP02">Assegno</option>
              <option value="MP01">Contanti</option>
              <option value="BTC">Bitcoin (indirizzo dal primo wallet in Fornitore)</option>
            </SelectField>
          </div>
          <div class="field"><label>Giorni di scadenza predefiniti</label><input type="number" min="0" v-model.number="fatturazione.giorniScadenzaDefault"></div>
        </div>
      </div>
    </div>

    <div class="card" style="margin-bottom:0">
      <div class="card-head"><h2>₿ Wallet Bitcoin</h2></div>
      <div class="card-body">
        <p class="note-legal">Indirizzi proposti come destinazione quando registri un incasso in BTC su una fattura. Il primo è quello precompilato di default.</p>
        <div v-for="(w, i) in walletBtc" :key="i" class="form-grid" style="align-items:end;margin-top:8px">
          <div class="field"><label>Etichetta</label><input v-model="w.etichetta" placeholder="es. Wallet principale"></div>
          <div class="field">
            <label>Indirizzo</label>
            <div style="display:flex;gap:6px">
              <input v-model="w.indirizzo" placeholder="bc1..." style="flex:1">
              <button type="button" class="btn-icon" title="Rimuovi" aria-label="Rimuovi indirizzo" @click="rimuoviWalletBtc(i)">
                <svg viewBox="0 0 24 24" width="14" height="14" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round"><polyline points="3 6 5 6 21 6"/><path d="M19 6l-1 14a2 2 0 0 1-2 2H8a2 2 0 0 1-2-2L5 6"/><path d="M10 11v6"/><path d="M14 11v6"/><path d="M9 6V4a1 1 0 0 1 1-1h4a1 1 0 0 1 1 1v2"/></svg>
              </button>
            </div>
          </div>
        </div>
        <div style="margin-top:8px">
          <button type="button" class="btn btn-ok" @click="aggiungiWalletBtc">+ Aggiungi indirizzo</button>
        </div>

        <h3 class="sotto-titolo">Indirizzi noti</h3>
        <p class="note-legal">Indirizzi di controparte che hai etichettato nell'import BTC: servono a suggerire il tipo (acquisto, ricevuto, trasferimento). Si aggiungono dalla conferma di una transazione.</p>
        <p v-if="!indirizziNoti.length" class="note-legal">Nessun indirizzo salvato.</p>
        <div v-for="(n, i) in indirizziNoti" :key="n.indirizzo" class="form-grid" style="align-items:end;margin-top:8px">
          <div class="field"><label>{{ { exchange: 'Exchange', 'mio-wallet': 'Mio wallet', persona: 'Persona' }[n.categoria] }}</label><input v-model="n.etichetta" placeholder="Etichetta"></div>
          <div class="field">
            <label>Indirizzo</label>
            <div style="display:flex;gap:6px">
              <input :value="n.indirizzo" readonly style="flex:1">
              <button type="button" class="btn-icon" title="Rimuovi" aria-label="Rimuovi indirizzo noto" @click="indirizziNoti.splice(i, 1)">
                <svg viewBox="0 0 24 24" width="14" height="14" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round"><polyline points="3 6 5 6 21 6"/><path d="M19 6l-1 14a2 2 0 0 1-2 2H8a2 2 0 0 1-2-2L5 6"/></svg>
              </button>
            </div>
          </div>
        </div>

        <h3 class="sotto-titolo">Import automatico transazioni</h3>
        <p class="note-legal">
          Controlla periodicamente gli indirizzi qui sopra (mai altri) e propone le transazioni nuove nella vista Bitcoin (Importa BTC):
          nulla viene registrato senza la tua conferma.
        </p>
        <p class="note-legal">
          Privacy: ogni indirizzo configurato, insieme al tuo indirizzo IP, viene inviato sia al provider primario sia a quello di riserva
          (per confrontarne le risposte). Per evitarlo indica l'URL del tuo nodo.
        </p>
        <div class="field full riga-check">
          <input id="import-btc-privacy" type="checkbox" class="checkbox-app" v-model="importBtc.avvisoPrivacyAccettato">
          <label for="import-btc-privacy">Ho letto l'avviso privacy e accetto l'invio degli indirizzi ai provider</label>
        </div>
        <div class="field full riga-check">
          <input id="import-btc-abilitato" type="checkbox" class="checkbox-app" v-model="importBtc.abilitato" :disabled="!importBtc.avvisoPrivacyAccettato || !walletBtc.length">
          <label for="import-btc-abilitato">Controllo automatico attivo</label>
        </div>
        <p v-if="!importBtc.avvisoPrivacyAccettato || !walletBtc.length" class="note-legal">
          Per attivarlo servono almeno un indirizzo wallet e l'accettazione dell'avviso privacy.
        </p>

        <h3 class="sotto-titolo">Riconoscimento exchange</h3>
        <p class="note-legal">
          Privacy: per riconoscere se una controparte è un exchange, l'indirizzo della controparte di ogni nuova transazione (non i tuoi indirizzi),
          insieme al tuo indirizzo IP, viene inviato a cryptolabel.io. Il risultato resta salvato sul computer. Il tipo è solo un suggerimento.
        </p>
        <div class="field full riga-check">
          <input id="import-btc-etichette-avviso" type="checkbox" class="checkbox-app" v-model="importBtc.etichetteEsterneAvviso">
          <label for="import-btc-etichette-avviso">Ho letto l'avviso privacy e accetto l'invio degli indirizzi di controparte a cryptolabel.io</label>
        </div>
        <div class="field full riga-check">
          <input id="import-btc-etichette" type="checkbox" class="checkbox-app" v-model="importBtc.etichetteEsterneAbilitate" :disabled="!importBtc.etichetteEsterneAvviso">
          <label for="import-btc-etichette">Riconosci gli exchange in automatico</label>
        </div>
        <p v-if="!importBtc.etichetteEsterneAvviso" class="note-legal">Per attivarlo accetta prima l'avviso privacy.</p>
        <div class="form-grid riga-import">
          <div class="field"><label for="import-btc-intervallo">Controlla ogni (minuti)</label><input id="import-btc-intervallo" type="number" min="1" v-model.number="importBtc.intervalloMinuti"></div>
          <p v-if="capacita.piattaforma !== 'desktop'" class="note-legal field-full full">Controllato quando apri l'app e, se il sistema lo consente, in background: l'intervallo è un minimo tra due controlli.</p>
          <div class="field"><label for="import-btc-conferme">Conferme minime</label><input id="import-btc-conferme" type="number" min="1" v-model.number="importBtc.confermeMinime"></div>
          <div class="field"><label for="import-btc-primario">URL provider primario</label><input id="import-btc-primario" type="url" v-model="importBtc.urlPrimario"></div>
          <div class="field"><label for="import-btc-riserva">URL provider di riserva</label><input id="import-btc-riserva" type="url" v-model="importBtc.urlFallback"></div>
        </div>
      </div>
    </div>
  </div>

  <!-- Popup elenco sedi INPS (J.1) -->
  <ListaPopup
    v-if="popupSedi" :voci="vociSedi" :model-value="forfettario.codiceSedeInps"
    titolo="Codice sede INPS" descrizione="Sede INPS da riportare nella sezione INPS dell'F24"
    @conferma="scegliSede" @chiudi="popupSedi = false"
  />

  <!-- Popup spiegazione AI (B.5 requisiti aliquota, riusabile) -->
  <Teleport to="body">
    <div v-if="popupAI" class="ai-overlay" @click.self="popupAI = null">
      <div class="ai-popup" role="dialog" aria-modal="true">
        <div class="ai-popup-header">
          <span class="ai-popup-titolo">{{ popupAI.titolo }}</span>
        </div>
        <div class="ai-popup-body"><div class="ai-popup-testo" v-html="renderMarkdown(popupAI.testo)"></div></div>
        <div class="ai-popup-footer"><button class="btn btn-blue" @click="popupAI = null">Chiudi</button></div>
      </div>
    </div>
  </Teleport>
</template>

<style scoped>
.tab-toggle { display: flex; gap: 8px; margin-bottom: 20px; }
.tab-pannello { display: flex; flex-direction: column; gap: 20px; }
.checkbox-row {
  display: grid; grid-template-columns: 1fr 1fr; gap: 16px;
}
.ateco-settore { display: block; font-size: .74rem; color: var(--muted); margin-top: 2px; }
/* btn-ai, btn-icon definiti in style.css globale */
.sotto-titolo { margin: 20px 0 4px; font-size: var(--font-size-md); }
.riga-check { flex-direction: row; align-items: center; gap: var(--gap-sm); margin-top: var(--gap-sm); }
.riga-check label { margin: 0; }
.riga-import { margin-top: var(--gap-sm); }
</style>

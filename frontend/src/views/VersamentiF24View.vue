<script>
import { ref } from 'vue';
// Anno della pagina F24, separato da quello delle altre viste: le scadenze dell'anno N cadono a giugno e novembre di
// N+1, quindi la pagina si apre sull'anno prima. Dura finché l'app resta aperta, come `annoSelezionato`. null = da decidere.
const annoF24 = ref(null);
</script>

<script setup>
import { chiediConferma } from '../composables/useConferma.js';
import { formattaEuro, dataIt } from '../composables/useFormati.js';
import { useTouch } from '../composables/useTouch.js';
import SelectField from '../components/common/SelectField.vue';
import DateField from '../components/common/DateField.vue';
import ModuloPopup from '../components/common/ModuloPopup.vue';
import F24Situazione from '../components/F24Situazione.vue';
// Pagina F24: scadenze, bollo, crediti e prospetto (F24Situazione), poi i versamenti effettivi
// inseriti a mano e confrontati con l'imposta stimata dal regime forfettario.
import { computed, onMounted, watch } from 'vue';
import { api } from '../services/api.js';

const anni = Array.from({ length: 6 }, (_, i) => new Date().getFullYear() - i);
const impostaStimata = ref(0);
const versamenti = ref([]);
const errore = ref('');
const esitoImport = ref('');
const { isTouch } = useTouch();
const situazione = ref(null);
// Dopo una modifica ai versamenti si aggiorna tutta la pagina.
async function aggiornaPagina() {
  situazione.value?.ricarica();
  await carica();
}

const ricerca = ref('');
const filtroTipo = ref('');
const tipiVersamento = ['Imposta sostitutiva', 'INPS', 'Altro'];

const codiciTributo = ['', '1790', '1791', '1792', '1715', '1727', '1728', '1729', 'PXX', 'P10'];
const mostraFormVersamento = ref(false);
const versamentoVuoto = () => ({ data: '', tipo: tipiVersamento[0], importo: null, codice: '', annoRiferimento: '' });
const nuovoVersamento = ref(versamentoVuoto());
const esitoVersamento = ref('');

const testoIncollato = ref('');
const anteprimaImport = ref(null);
const importando = ref(false);

async function anteprimaImportaTesto() {
  errore.value = '';
  esitoImport.value = '';
  anteprimaImport.value = null;
  try {
    const { versamenti: trovati } = await api.anteprimaImportVersamentiF24(testoIncollato.value);
    anteprimaImport.value = trovati;
  } catch (err) {
    errore.value = err.message;
  }
}

async function confermaImportaTesto() {
  importando.value = true;
  errore.value = '';
  esitoImport.value = '';
  try {
    const { importati, aggiornati } = await api.importaVersamentiF24(testoIncollato.value);
    anteprimaImport.value = null;
    testoIncollato.value = '';
    esitoImport.value = `Versamenti importati: ${importati.length}${aggiornati ? ` (${aggiornati} già presenti, aggiornati)` : ''}.`;
    await aggiornaPagina();
  } catch (err) {
    errore.value = err.message;
  } finally {
    importando.value = false;
  }
}

// Anno prima se ha un piano o versamenti, altrimenti (o se non si può leggere) quello in corso.
async function scegliAnnoIniziale() {
  const oggi = new Date().toLocaleDateString('en-CA', { timeZone: 'Europe/Rome' });
  const corrente = Number(oggi.slice(0, 4));
  // Il piano dell'anno prima finisce col II acconto del 30 novembre, spostato a lunedì se cade nel fine settimana.
  const ultima = new Date(Date.UTC(corrente, 10, 30));
  ultima.setUTCDate(30 + ({ 6: 2, 0: 1 }[ultima.getUTCDay()] ?? 0));
  if (oggi > ultima.toISOString().slice(0, 10)) {
    annoF24.value ??= corrente;
    return;
  }
  try {
    const [piano, elenco] = await Promise.all([api.versamentiStimati(corrente - 1), api.versamentiF24(corrente - 1)]);
    annoF24.value ??= piano.scadenze.length || piano.crediti.length || elenco.length ? corrente - 1 : corrente;
  } catch {
    annoF24.value ??= corrente;
  }
}

async function carica() {
  errore.value = '';
  try {
    const [dashboard, elenco] = await Promise.all([
      api.dashboardForfettario(annoF24.value),
      api.versamentiF24(annoF24.value),
    ]);
    impostaStimata.value = dashboard.impostaStimata;
    versamenti.value = elenco;
  } catch (err) {
    errore.value = err.message;
  }
}

async function salvaVersamento() {
  esitoImport.value = '';
  esitoVersamento.value = '';
  const { annoRiferimento, ...dati } = nuovoVersamento.value;
  try {
    await api.aggiungiVersamentoF24({ ...dati, ...(dati.tipo === 'INPS' && annoRiferimento ? { annoRiferimento } : {}) });
    const annoPagamento = Number(dati.data.slice(0, 4));
    if (annoPagamento !== annoF24.value) esitoVersamento.value = `Versamento del ${dataIt(dati.data)} registrato: è nell'elenco dell'anno ${annoPagamento}.`;
    nuovoVersamento.value = versamentoVuoto();
    mostraFormVersamento.value = false;
    await aggiornaPagina();
  } catch (err) {
    errore.value = err.message;
  }
}

async function rimuoviVersamento(id) {
  if (!(await chiediConferma('Eliminare il versamento registrato?', { titolo: 'Elimina versamento', ok: 'Elimina' }))) return;
  esitoImport.value = '';
  try {
    await api.eliminaVersamentoF24(id);
    await aggiornaPagina();
  } catch (err) {
    errore.value = err.message;
  }
}

onMounted(() => (annoF24.value === null ? scegliAnnoIniziale() : carica()));
watch(annoF24, () => { esitoImport.value = ''; esitoVersamento.value = ''; carica(); });

const versamentiFiltrati = computed(() => versamenti.value.filter((v) => {
  if (filtroTipo.value && v.tipo !== filtroTipo.value) return false;
  if (ricerca.value && !v.tipo.toLowerCase().includes(ricerca.value.toLowerCase())) return false;
  return true;
}));

// Si confronta con la sola imposta: i contributi INPS restano fuori.
const totaleVersato = computed(() => versamenti.value.filter((v) => v.tipo !== 'INPS').reduce((tot, v) => tot + v.importo, 0));

function esportaCsv() {
  window.open(api.urlExportVersamentiF24(annoF24.value), '_blank');
}
</script>

<template>
  <div>
    <div class="page-head">
      <div><h1>F24</h1><p>Scadenze, versamenti e crediti</p></div>
      <SelectField titolo="Anno" descrizione="Anno di scadenze e versamenti da mostrare" v-model.number="annoF24" class="status">
        <option v-for="a in anni" :key="a" :value="a">{{ a }}</option>
      </SelectField>
    </div>

    <p v-if="errore" class="note-legal">Errore: {{ errore }}</p>

    <p v-if="annoF24 === null" class="note-legal">Caricamento…</p>
    <template v-else>
    <div class="summary-row">
      <div class="stat"><div class="label">Imposta stimata</div><div class="value">{{ formattaEuro(impostaStimata) }}</div></div>
      <div class="stat" :class="totaleVersato >= impostaStimata ? 'ok' : 'warn'">
        <div class="label">Versato (senza INPS)</div><div class="value">{{ formattaEuro(totaleVersato) }}</div>
      </div>
      <div class="stat"><div class="label">Residuo da versare</div><div class="value">{{ formattaEuro(Math.max(impostaStimata - totaleVersato, 0)) }}</div></div>
    </div>

    <F24Situazione ref="situazione" :anno="annoF24" />

    <div class="card" style="margin-top:20px">
      <div class="card-head">
        <h2>Elenco versamenti {{ annoF24 }}</h2>
        <button type="button" class="btn btn-blue" @click="esportaCsv">Esporta CSV</button>
      </div>
      <div class="card-body">
        <div style="display:flex;gap:12px;flex-wrap:wrap">
          <div class="field"><label>Cerca per tipo</label><input type="text" v-model="ricerca" placeholder="es. INPS"></div>
          <div class="field">
            <label>Filtra tipo</label>
            <SelectField titolo="Filtra per tipo" descrizione="Mostra solo i versamenti del tipo scelto" v-model="filtroTipo">
              <option value="">Tutti</option>
              <option v-for="t in tipiVersamento" :key="t" :value="t">{{ t }}</option>
            </SelectField>
          </div>
        </div>

        <div style="overflow-x:auto">
        <table class="data-table" style="margin-top:16px">
          <thead><tr><th>Data</th><th>Tipo</th><th>Codice</th><th>Anno rif.</th><th>Importo</th><th></th></tr></thead>
          <tbody>
            <tr v-for="v in versamentiFiltrati" :key="v.id">
              <td>{{ dataIt(v.data) }}</td>
              <td>{{ v.tipo }}</td>
              <td>{{ v.codice || '—' }}</td>
              <td>{{ v.annoRiferimento || '—' }}</td>
              <td>{{ formattaEuro(v.importo) }}</td>
              <td><button class="btn-icon" @click="rimuoviVersamento(v.id)" title="Elimina" aria-label="Elimina versamento">✕</button></td>
            </tr>
            <tr v-if="!versamentiFiltrati.length"><td colspan="6" class="note-legal">Nessun versamento.</td></tr>
          </tbody>
        </table>
        </div>

        <p v-if="esitoVersamento" class="note-legal" role="status">{{ esitoVersamento }}</p>
        <button type="button" class="btn btn-ok" style="margin-top:20px" @click="mostraFormVersamento = true">Aggiungi versamento</button>
        <ModuloPopup v-if="mostraFormVersamento" come-form titolo="Nuovo versamento" descrizione="Registra un F24 già pagato" @invia="salvaVersamento" @chiudi="mostraFormVersamento = false">
          <div class="field"><label>Data</label><DateField v-model="nuovoVersamento.data" titolo="Data versamento" descrizione="Giorno in cui è stato pagato l'F24" required /></div>
          <div class="field">
            <label>Tipo</label>
            <SelectField titolo="Tipo versamento" descrizione="Imposta o contributo versato" v-model="nuovoVersamento.tipo">
              <option v-for="t in tipiVersamento" :key="t" :value="t">{{ t }}</option>
            </SelectField>
          </div>
          <div class="field">
            <label>Codice (opzionale)</label>
            <SelectField titolo="Codice tributo" descrizione="Codice del versamento, facoltativo" v-model="nuovoVersamento.codice">
              <option value="">—</option>
              <option v-for="c in codiciTributo.filter(x => x)" :key="c" :value="c">{{ c }}</option>
            </SelectField>
          </div>
          <div class="field">
            <label id="etichetta-anno-rif">Anno di riferimento (opzionale)</label>
            <SelectField titolo="Anno di riferimento" descrizione="Anno a cui si riferiscono i contributi" v-model="nuovoVersamento.annoRiferimento"
              :disabled="nuovoVersamento.tipo !== 'INPS'" :aria-disabled="nuovoVersamento.tipo !== 'INPS'" aria-labelledby="etichetta-anno-rif" aria-describedby="nota-anno-rif">
              <option value="">—</option>
              <option v-for="a in anni" :key="a" :value="a">{{ a }}</option>
            </SelectField>
            <p id="nota-anno-rif" class="note-legal">{{ nuovoVersamento.tipo === 'INPS'
              ? 'Per un acconto è l\'anno del pagamento, per un saldo l\'anno prima. Senza anno il versamento non conta tra gli acconti nella stima.'
              : 'Serve solo per i versamenti di tipo INPS.' }}</p>
          </div>
          <div class="field"><label>Importo (€)</label><input type="number" step="0.01" min="0.01" v-model.number="nuovoVersamento.importo" required></div>
          <template #azioni>
            <button type="submit" class="btn btn-ok">Aggiungi</button>
            <button type="button" class="btn btn-warn" @click="mostraFormVersamento = false">Annulla</button>
          </template>
        </ModuloPopup>
      </div>
    </div>

    <div class="card" style="margin-top:20px">
      <div class="card-head"><h2>Importa da Cassetto Fiscale</h2></div>
      <div class="card-body">
        <p class="note-legal">
          Nel <a href="https://cassetto.agenziaentrate.gov.it" target="_blank" rel="noopener">Cassetto Fiscale</a>,
          apri Versamenti → Modello F24, {{ isTouch
            ? 'tieni premuto sul testo, scegli «Seleziona tutto» e «Copia», poi tieni premuto nel riquadro qui sotto e scegli «Incolla».'
            : 'seleziona tutta la pagina (cmd+A), copia (cmd+C) e incolla qui sotto (cmd+V).' }}
          Vengono riconosciuti data e importo di ogni versamento (il tributo specifico non è riportato in questa vista,
          va corretto a mano il tipo se serve distinguerlo).
        </p>
        <textarea
          v-model="testoIncollato"
          rows="8"
          placeholder="Incolla qui il testo copiato dalla pagina Versamenti del Cassetto Fiscale…"
          style="width:100%;margin-top:10px;border:1px solid var(--line);border-radius:8px;padding:10px;background:var(--ground);color:var(--ink);font-family:inherit;font-size:.86rem;resize:vertical"
        ></textarea>
        <div style="display:flex;gap:10px;margin-top:10px">
          <button type="button" class="btn btn-ok" :disabled="!testoIncollato" @click="anteprimaImportaTesto">Analizza</button>
          <button v-if="anteprimaImport?.length" type="button" class="btn btn-ok" :disabled="importando" @click="confermaImportaTesto">
            Importa {{ anteprimaImport.length }} versamenti
          </button>
        </div>
        <p v-if="esitoImport" class="note-legal" role="status">{{ esitoImport }}</p>

        <table v-if="anteprimaImport?.length" class="data-table" style="margin-top:16px">
          <thead><tr><th>Data</th><th>Tipo</th><th>Importo</th></tr></thead>
          <tbody>
            <tr v-for="(v, i) in anteprimaImport" :key="i">
              <td>{{ dataIt(v.data) }}</td>
              <td>{{ v.tipo }}</td>
              <td>{{ formattaEuro(v.importo) }}</td>
            </tr>
          </tbody>
        </table>
      </div>
    </div>
    </template>
  </div>
</template>

<style scoped>
/* btn-icon definito in style.css globale */
</style>

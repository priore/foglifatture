<script setup>
import { annoSelezionato } from '../composables/useAnnoSelezionato.js';
import { chiediConferma } from '../composables/useConferma.js';
import { formattaEuro } from '../composables/useFormati.js';
import SelectField from '../components/common/SelectField.vue';
import DateField from '../components/common/DateField.vue';
import ModuloPopup from '../components/common/ModuloPopup.vue';
import F24Situazione from '../components/F24Situazione.vue';
// Pagina F24: scadenze, bollo, crediti e prospetto (F24Situazione), poi i versamenti effettivi
// inseriti a mano e confrontati con l'imposta stimata dal regime forfettario.
import { ref, computed, onMounted, watch } from 'vue';
import { api } from '../services/api.js';

const anni = Array.from({ length: 6 }, (_, i) => new Date().getFullYear() - i);
const impostaStimata = ref(0);
const versamenti = ref([]);
const errore = ref('');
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
const nuovoVersamento = ref({ data: '', tipo: tipiVersamento[0], importo: null, codice: '' });

const testoIncollato = ref('');
const anteprimaImport = ref(null);
const importando = ref(false);

async function anteprimaImportaTesto() {
  errore.value = '';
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
  try {
    const { importati, aggiornati } = await api.importaVersamentiF24(testoIncollato.value);
    anteprimaImport.value = null;
    testoIncollato.value = '';
    errore.value = aggiornati ? `Importati ${importati.length} (${aggiornati} già presenti, aggiornati).` : '';
    await aggiornaPagina();
  } catch (err) {
    errore.value = err.message;
  } finally {
    importando.value = false;
  }
}

async function carica() {
  errore.value = '';
  try {
    const [dashboard, elenco] = await Promise.all([
      api.dashboardForfettario(annoSelezionato.value),
      api.versamentiF24(annoSelezionato.value),
    ]);
    impostaStimata.value = dashboard.impostaStimata;
    versamenti.value = elenco;
  } catch (err) {
    errore.value = err.message;
  }
}

async function salvaVersamento() {
  try {
    await api.aggiungiVersamentoF24(nuovoVersamento.value);
    nuovoVersamento.value = { data: '', tipo: tipiVersamento[0], importo: null, codice: '' };
    mostraFormVersamento.value = false;
    await aggiornaPagina();
  } catch (err) {
    errore.value = err.message;
  }
}

async function rimuoviVersamento(id) {
  if (!(await chiediConferma('Eliminare il versamento registrato?', { titolo: 'Elimina versamento', ok: 'Elimina' }))) return;
  try {
    await api.eliminaVersamentoF24(id);
    await aggiornaPagina();
  } catch (err) {
    errore.value = err.message;
  }
}

onMounted(carica);
watch(annoSelezionato, carica);

const versamentiFiltrati = computed(() => versamenti.value.filter((v) => {
  if (filtroTipo.value && v.tipo !== filtroTipo.value) return false;
  if (ricerca.value && !v.tipo.toLowerCase().includes(ricerca.value.toLowerCase())) return false;
  return true;
}));

const totaleVersato = computed(() => versamenti.value.reduce((tot, v) => tot + v.importo, 0));

function esportaCsv() {
  window.open(api.urlExportVersamentiF24(annoSelezionato.value), '_blank');
}
</script>

<template>
  <div>
    <div class="page-head">
      <div><h1>F24</h1><p>Scadenze, versamenti e crediti</p></div>
      <SelectField titolo="Anno" descrizione="Anno di scadenze e versamenti da mostrare" v-model.number="annoSelezionato" class="status">
        <option v-for="a in anni" :key="a" :value="a">{{ a }}</option>
      </SelectField>
    </div>

    <p v-if="errore" class="note-legal">Errore: {{ errore }}</p>

    <div class="summary-row">
      <div class="stat"><div class="label">Imposta stimata</div><div class="value">{{ formattaEuro(impostaStimata) }}</div></div>
      <div class="stat" :class="totaleVersato >= impostaStimata ? 'ok' : 'warn'">
        <div class="label">Versato</div><div class="value">{{ formattaEuro(totaleVersato) }}</div>
      </div>
      <div class="stat"><div class="label">Residuo da versare</div><div class="value">{{ formattaEuro(Math.max(impostaStimata - totaleVersato, 0)) }}</div></div>
    </div>

    <F24Situazione ref="situazione" />

    <div class="card" style="margin-top:20px">
      <div class="card-head">
        <h2>Elenco versamenti {{ annoSelezionato }}</h2>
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

        <table class="data-table" style="margin-top:16px">
          <thead><tr><th>Data</th><th>Tipo</th><th>Codice</th><th>Importo</th><th></th></tr></thead>
          <tbody>
            <tr v-for="v in versamentiFiltrati" :key="v.id">
              <td>{{ v.data }}</td>
              <td>{{ v.tipo }}</td>
              <td>{{ v.codice || '—' }}</td>
              <td>{{ formattaEuro(v.importo) }}</td>
              <td><button class="btn-icon" @click="rimuoviVersamento(v.id)" title="Elimina" aria-label="Elimina versamento">✕</button></td>
            </tr>
            <tr v-if="!versamentiFiltrati.length"><td colspan="5" class="note-legal">Nessun versamento.</td></tr>
          </tbody>
        </table>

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
          apri Versamenti → Modello F24, seleziona tutta la pagina (cmd+A), copia (cmd+C) e incolla qui sotto (cmd+V).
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

        <table v-if="anteprimaImport?.length" class="data-table" style="margin-top:16px">
          <thead><tr><th>Data</th><th>Tipo</th><th>Importo</th></tr></thead>
          <tbody>
            <tr v-for="(v, i) in anteprimaImport" :key="i">
              <td>{{ v.data }}</td>
              <td>{{ v.tipo }}</td>
              <td>{{ formattaEuro(v.importo) }}</td>
            </tr>
          </tbody>
        </table>
      </div>
    </div>
  </div>
</template>

<style scoped>
/* btn-icon definito in style.css globale */
</style>

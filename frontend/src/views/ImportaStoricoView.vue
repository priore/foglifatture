<script setup>
import { formattaEuro, dataIt } from '../composables/useFormati.js';
import SelectField from '../components/common/SelectField.vue';
// Import di storico pregresso: timesheet da xls originale (stesso layout del template),
// fatture da XML FatturaPA già emesse. Azione one-off, indipendente dalla configurazione.
import { ref, computed, onMounted, watch } from 'vue';
import { useRoute, useRouter } from 'vue-router';
import { api } from '../services/api.js';
import { caricaQuota, daAccantonare } from '../composables/useAccantonamento.js';
import { PASSI_IMPORTA_STORICO as PASSI } from '../wizardImportaStoricoPassi.js';
import MonthSwitcher from '../components/common/MonthSwitcher.vue';
import FileDrop from '../components/common/FileDrop.vue';
import { capacita } from '../composables/useCapacita.js';
import TabbarPassi from '../components/common/TabbarPassi.vue';

const route = useRoute();
const router = useRouter();
// La sezione attiva vive nella query string (?passo=N), come in Impostazioni,
// così si può linkare direttamente una scheda con router-link.
const passoAttivo = computed({
  get: () => {
    const n = Number(route.query.passo);
    return Number.isInteger(n) && n >= 0 && n < PASSI.length ? n : 0;
  },
  set: (n) => router.push({ query: { ...route.query, passo: n } }),
});

const oggi = new Date();
const annoTimesheet = ref(oggi.getFullYear());
const meseTimesheet = ref(oggi.getMonth() + 1);
const fileTimesheet = ref(null);
const fileTimesheetMulti = ref([]);
const importandoTimesheet = ref(false);
const esitoTimesheet = ref('');

const clienti = ref([]);
const clienteIdTimesheet = ref(null);
const clienteIdFattura = ref(''); // opzionale: solo se il match automatico per p.iva fallisce

const fileFattura = ref(null);
const fileFatturaMulti = ref([]);
const importandoFattura = ref(false);
const esitoFattura = ref('');

// Esito di un import batch: un risultato ok/errore per file, mostrato come lista invece
// del messaggio singolo usato per l'import di un file solo.
function formattaEsitoBatch(risultati) {
  return risultati
    .map(r => r.ok ? `✓ ${r.file}${r.nota ? ` (${r.nota})` : ''}` : `✗ ${r.file}: ${r.errore}`)
    .join('\n');
}

onMounted(async () => {
  const config = await api.getConfig();
  clienti.value = config.clienti.filter(c => c.attivo);
  clienteIdTimesheet.value = clienti.value[0]?.id ?? null;
});

const passwordEsporta = ref('');
const esportandoBackup = ref(false);
const esitoEsportaBackup = ref('');

const fileBackup = ref(null);
const passwordRipristina = ref('');
const ripristinandoBackup = ref(false);
const esitoRipristinaBackup = ref('');
const serveRiavvio = ref(false);
const riavviando = ref(false);

async function importaTimesheet() {
  if (!clienteIdTimesheet.value) return;
  importandoTimesheet.value = true;
  esitoTimesheet.value = '';
  try {
    if (fileTimesheetMulti.value.length) {
      const { risultati } = await api.importaTimesheetBatch(clienteIdTimesheet.value, fileTimesheetMulti.value);
      esitoTimesheet.value = formattaEsitoBatch(risultati);
    } else if (fileTimesheet.value) {
      await api.importaTimesheet(annoTimesheet.value, meseTimesheet.value, clienteIdTimesheet.value, fileTimesheet.value);
      esitoTimesheet.value = `Importato: timesheet ${meseTimesheet.value}/${annoTimesheet.value}`;
    }
  } catch (err) {
    esitoTimesheet.value = `Errore: ${err.message}`;
  } finally {
    importandoTimesheet.value = false;
  }
}

async function importaFattura() {
  if (!fileFattura.value && !fileFatturaMulti.value.length) return;
  importandoFattura.value = true;
  esitoFattura.value = '';
  try {
    if (fileFatturaMulti.value.length) {
      const { risultati } = await api.importaFatturaBatch(fileFatturaMulti.value, clienteIdFattura.value || undefined);
      esitoFattura.value = formattaEsitoBatch(risultati);
    } else {
      const invoice = await api.importaFattura(fileFattura.value, clienteIdFattura.value || undefined);
      const notaArchivio = invoice.archiviato ? ' · XML copiato in archivio' : ' · XML già presente in archivio, non toccato';
      esitoFattura.value = `Importata: fattura n.${invoice.numero} del ${invoice.mese}/${invoice.anno}${notaArchivio}`;
    }
  } catch (err) {
    esitoFattura.value = `Errore: ${err.message}`;
  } finally {
    importandoFattura.value = false;
  }
}

// Import ZIP: anteprima dei file riconosciuti, poi import dei soli selezionati.
const fileZip = ref(null);
const vociZip = ref([]);
const selezionatiZip = ref(new Set());
const analizzandoZip = ref(false);
const importandoZip = ref(false);
const erroreAnteprimaZip = ref('');
const esitoZip = ref('');
const archivioMancante = ref(false); // senza cartella archivio le ricevute non si possono importare
const DESCRIZIONE_TIPO_ZIP = { fattura: 'Fattura', ricevuta: 'Ricevuta SDI', ignorato: 'Ignorato' };

async function analizzaZip(files) {
  fileZip.value = files[0] ?? null;
  vociZip.value = [];
  archivioMancante.value = false;
  esitoZip.value = '';
  erroreAnteprimaZip.value = '';
  if (!fileZip.value) return;
  await caricaAnteprimaZip();
}

// Gli avvisi dipendono dal cliente scelto: cambiandolo l'anteprima si rifà, la selezione dei file resta.
let richiestaAnteprima = 0;
async function caricaAnteprimaZip() {
  const richiesta = ++richiestaAnteprima;
  const primaVolta = !vociZip.value.length;
  analizzandoZip.value = true;
  erroreAnteprimaZip.value = '';
  try {
    const { file, archivioMancante: senzaArchivio } = await api.analizzaZip(fileZip.value, clienteIdFattura.value || undefined);
    if (richiesta !== richiestaAnteprima) return;
    vociZip.value = file;
    archivioMancante.value = Boolean(senzaArchivio);
    if (primaVolta) selezionatiZip.value = new Set(file.filter(f => !nonImportabile(f)).map(f => f.nome));
  } catch (err) {
    if (richiesta !== richiestaAnteprima) return;
    vociZip.value = [];
    erroreAnteprimaZip.value = `Errore: ${err.message}`;
  }
  analizzandoZip.value = false;
}
watch(clienteIdFattura, () => { if (fileZip.value) caricaAnteprimaZip(); });

const nonImportabile = (v) => v.tipo === 'ignorato' || (v.tipo === 'ricevuta' && archivioMancante.value);

function alternaZip(nome) {
  const s = new Set(selezionatiZip.value);
  if (!s.delete(nome)) s.add(nome);
  selezionatiZip.value = s;
}

async function importaZip() {
  importandoZip.value = true;
  esitoZip.value = '';
  try {
    const { risultati } = await api.importaZip(fileZip.value, [...selezionatiZip.value], clienteIdFattura.value || undefined);
    esitoZip.value = formattaEsitoBatch(risultati);
  } catch (err) {
    esitoZip.value = `Errore: ${err.message}`;
  } finally {
    importandoZip.value = false;
  }
}

const analizzandoPagamenti = ref(false);
const erroreProposte = ref('');
const propostePagamenti = ref([]);
const confermatiPagamenti = ref(new Set());
const fattureApertePagamenti = ref([]);
// Chiave "anno-mese-clienteId" scelta per riga proposta i: preselezionata dal suggerimento
// (match per importo), ma sempre modificabile — mai salvata senza conferma esplicita.
const scelteFatturaPagamenti = ref({});

function chiaveFattura(f) {
  return `${f.anno}-${f.mese}-${f.clienteId}`;
}

function nomeCliente(clienteId) {
  return clienti.value.find(c => c.id === clienteId)?.denominazione || clienteId;
}

// Usa i candidati del backend (ordinati per vicinanza |residuo - importo|, in fondo quelle
// già preselezionate per un altro movimento) invece dell'ordine grezzo di caricamento.
function fatturePerImporto(importo, proposta) {
  if (proposta?.candidati) {
    return proposta.candidati.map(c => fattureApertePagamenti.value.find(f => chiaveFattura(f) === chiaveFattura(c))).filter(Boolean);
  }
  return fattureApertePagamenti.value.filter(f => importo <= f.residuo + 0.01);
}

async function analizzaFilePagamenti(files) {
  const file = files[0];
  if (!file) return;
  erroreProposte.value = '';
  propostePagamenti.value = [];
  confermatiPagamenti.value = new Set();
  scelteFatturaPagamenti.value = {};
  analizzandoPagamenti.value = true;
  try {
    const [{ proposte: trovate }, aperte] = await Promise.all([
      api.analizzaCsvPagamenti(file),
      api.fattureAperte(),
    ]);
    propostePagamenti.value = trovate;
    new Set(trovate.map((p) => Number(String(p.data).slice(0, 4)))).forEach(caricaQuota);
    fattureApertePagamenti.value = aperte;
    trovate.forEach((p, i) => {
      scelteFatturaPagamenti.value[i] = p.fattura ? chiaveFattura(p.fattura) : '';
    });
  } catch (err) {
    erroreProposte.value = err.message;
  } finally {
    analizzandoPagamenti.value = false;
  }
}

// Una conferma alla volta: un doppio clic registrerebbe due incassi, e due conferme contemporanee
// sulla stessa fattura si sovrascriverebbero.
const confermaInCorso = ref(false);

async function confermaPagamento(proposta, indice) {
  if (confermaInCorso.value) return;
  const chiave = scelteFatturaPagamenti.value[indice];
  const fattura = fattureApertePagamenti.value.find(f => chiaveFattura(f) === chiave);
  if (!fattura) return;
  confermaInCorso.value = true;
  try {
    const { fattura: fatturaAggiornata } = await api.confermaPagamentoFattura(fattura.anno, fattura.mese, fattura.clienteId, proposta.data, proposta.importo);
    confermatiPagamenti.value.add(indice);
    if (fatturaAggiornata.residuo > 0) {
      // Fattura ancora aperta (pagamento parziale): aggiorna il residuo in lista invece di
      // rimuoverla, così resta selezionabile per abbinare eventuali movimenti CSV successivi.
      fattureApertePagamenti.value = fattureApertePagamenti.value.map(f =>
        chiaveFattura(f) === chiave ? { ...f, residuo: fatturaAggiornata.residuo } : f
      );
    } else {
      fattureApertePagamenti.value = fattureApertePagamenti.value.filter(f => chiaveFattura(f) !== chiave);
    }
  } catch (err) {
    erroreProposte.value = err.message;
  } finally {
    confermaInCorso.value = false;
  }
}

async function esportaBackup() {
  if (!passwordEsporta.value) return;
  esportandoBackup.value = true;
  esitoEsportaBackup.value = '';
  try {
    const { blob, nomeFile } = await api.esportaBackup(passwordEsporta.value);
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = nomeFile;
    link.click();
    URL.revokeObjectURL(url);
    esitoEsportaBackup.value = capacita.piattaforma === 'desktop' ? 'Backup scaricato' : 'Backup esportato';
    passwordEsporta.value = '';
  } catch (err) {
    esitoEsportaBackup.value = `Errore: ${err.message}`;
  } finally {
    esportandoBackup.value = false;
  }
}

async function ripristinaBackup() {
  if (!fileBackup.value || !passwordRipristina.value) return;
  ripristinandoBackup.value = true;
  esitoRipristinaBackup.value = '';
  try {
    const risultato = await api.ripristinaBackup(fileBackup.value, passwordRipristina.value);
    if (document.documentElement.dataset.shell) {
      // Nella shell non c'è un processo da riavviare: la pagina si ricarica per leggere i dati ripristinati (cache di fornitore e clienti).
      esitoRipristinaBackup.value = `Ripristinati ${risultato.fileRipristinati} file. Ricarico i dati…`;
      setTimeout(() => location.reload(), 1200);
    } else {
      esitoRipristinaBackup.value = `Ripristinati ${risultato.fileRipristinati} file. Riavvia l'app per applicare i dati.`;
      serveRiavvio.value = true;
    }
    passwordRipristina.value = '';
  } catch (err) {
    esitoRipristinaBackup.value = `Errore: ${err.message}`;
  } finally {
    ripristinandoBackup.value = false;
  }
}

async function riavvia() {
  riavviando.value = true;
  try {
    await api.riavviaApp();
    esitoRipristinaBackup.value = 'Riavvio in corso…';
    serveRiavvio.value = false;
  } catch (err) {
    esitoRipristinaBackup.value = `Errore: ${err.message}`;
  } finally {
    riavviando.value = false;
  }
}
</script>

<template>
  <div>
    <div class="intestazione-fissa">
      <div class="page-head">
        <div>
          <h1>Importa storico</h1>
          <p>Recupera mesi passati non ancora presenti nell'app</p>
        </div>
      </div>

      <TabbarPassi v-model="passoAttivo" :passi="PASSI" />
    </div>

    <p v-if="passoAttivo <= 1" class="note-legal">
      La griglia timesheet e la fattura importate diventano subito visibili/modificabili
      nelle rispettive schermate.
    </p>

    <div class="card" style="margin-top:16px" v-if="passoAttivo === 0">
      <div class="card-head"><h2>Importa Timesheet da Excel</h2></div>
      <div class="card-body" style="display:flex;flex-direction:column;gap:10px">
        <p class="note-legal">File xls con lo stesso layout del foglio originale (MRO Pianificazione Mensile).</p>
        <div class="form-grid">
          <div class="field full"><label>Mese</label><MonthSwitcher v-model:anno="annoTimesheet" v-model:mese="meseTimesheet" /></div>
          <div class="field" v-if="clienti.length > 1">
            <label>Cliente</label>
            <SelectField titolo="Cliente" descrizione="Cliente a cui assegnare i timesheet importati" v-model="clienteIdTimesheet">
              <option v-for="c in clienti" :key="c.id" :value="c.id">{{ c.denominazione || 'Cliente senza nome' }}</option>
            </SelectField>
          </div>
          <div class="field field-full full">
            <label>File .xls (uno o più; anno/mese letti dal file)</label>
            <FileDrop
              accept=".xls,.xlsx"
              multiple
              label="Trascina i file .xls o clicca per sfogliare"
              label-touch="Tocca per scegliere i file .xls"
              @change="files => { fileTimesheetMulti = files; fileTimesheet = files.length === 1 ? files[0] : null; }"
            />
            <span v-if="fileTimesheetMulti.length" class="badge-mono">{{ fileTimesheetMulti.length }} file selezionati</span>
          </div>
          <div v-if="capacita.cartellaMultipla" class="field field-full full">
            <label>Oppure intera cartella</label>
            <FileDrop
              directory
              label="Trascina una cartella o clicca per sceglierla"
              @change="files => { fileTimesheetMulti = files.filter(f => /\.xlsx?$/i.test(f.name)); fileTimesheet = null; }"
            />
          </div>
        </div>
        <button class="btn btn-primary" :disabled="(!fileTimesheet && !fileTimesheetMulti.length) || !clienteIdTimesheet || importandoTimesheet" @click="importaTimesheet">
          {{ importandoTimesheet ? 'Importo…' : 'Importa timesheet' }}
        </button>
        <pre v-if="esitoTimesheet" class="badge-mono" style="white-space:pre-wrap">{{ esitoTimesheet }}</pre>
      </div>
    </div>

    <div class="card" style="margin-top:16px" v-if="passoAttivo === 1">
      <div class="card-head"><h2>Importa Fattura da XML FatturaPA</h2></div>
      <div class="card-body" style="display:flex;flex-direction:column;gap:10px">
        <p class="note-legal">Anno, mese e numero vengono letti direttamente dal file XML. Il cliente viene riconosciuto dalla partita IVA nell'XML; specificalo qui solo se l'import segnala di non riuscire a determinarlo automaticamente.</p>
        <div class="form-grid">
          <div class="field field-full full">
            <label>File .xml (uno o più)</label>
            <FileDrop
              accept=".xml"
              multiple
              label="Trascina i file .xml o clicca per sfogliare"
              label-touch="Tocca per scegliere i file .xml"
              @change="files => { fileFatturaMulti = files; fileFattura = files.length === 1 ? files[0] : null; }"
            />
            <span v-if="fileFatturaMulti.length" class="badge-mono">{{ fileFatturaMulti.length }} file selezionati</span>
          </div>
          <div v-if="capacita.cartellaMultipla" class="field field-full full">
            <label>Oppure intera cartella</label>
            <FileDrop
              directory
              label="Trascina una cartella o clicca per sceglierla"
              @change="files => { fileFatturaMulti = files.filter(f => /\.xml$/i.test(f.name)); fileFattura = null; }"
            />
          </div>
          <div class="field field-full full" v-if="clienti.length > 1">
            <label>Cliente (solo se richiesto)</label>
            <SelectField titolo="Cliente delle fatture" descrizione="Cliente delle fatture importate, o riconoscimento automatico" v-model="clienteIdFattura" :disabled="importandoZip">
              <option value="">Riconosci automaticamente</option>
              <option v-for="c in clienti" :key="c.id" :value="c.id">{{ c.denominazione || 'Cliente senza nome' }}</option>
            </SelectField>
            <p v-if="importandoZip" class="note-legal">Il cliente si può cambiare al termine dell'import dello ZIP.</p>
          </div>
        </div>
        <button class="btn btn-primary" :disabled="(!fileFattura && !fileFatturaMulti.length) || importandoFattura" @click="importaFattura">
          {{ importandoFattura ? 'Importo…' : 'Importa fattura' }}
        </button>
        <pre v-if="esitoFattura" class="badge-mono" style="white-space:pre-wrap">{{ esitoFattura }}</pre>
      </div>
    </div>

    <div class="card" style="margin-top:16px" v-if="passoAttivo === 1">
      <div class="card-head"><h2>Importa archivio ZIP (fatture e ricevute SDI)</h2></div>
      <div class="card-body" style="display:flex;flex-direction:column;gap:10px">
        <p class="note-legal">Lo ZIP scaricato dal portale Fatture e Corrispettivi si carica così com'è: ogni file è riconosciuto dal contenuto. Vedi l'anteprima, poi importa solo i file scelti. Le ricevute vanno {{ capacita.cartellaLibera ? 'nella cartella archivio SDI' : 'nell\'archivio SDI dell\'app' }}; quelle già presenti non vengono toccate. Il cliente segue la scelta del riquadro sopra.</p>
        <FileDrop accept=".zip" label="Trascina lo ZIP o clicca per sfogliare" label-touch="Tocca per scegliere lo ZIP" :disabled="analizzandoZip || importandoZip" @change="analizzaZip" />
        <p v-if="archivioMancante" class="note-legal avviso-archivio" role="status" style="color:var(--warn)">
          Cartella archivio SDI non configurata: le ricevute non si possono importare.
          <router-link :to="{ path: '/impostazioni', query: { passo: 'PEC' } }">Impostala in Impostazioni → PEC</router-link>, poi ricarica lo ZIP.
        </p>
        <table v-if="vociZip.length" class="data-table">
          <thead><tr><th></th><th>File</th><th>Tipo</th><th>Dettaglio</th></tr></thead>
          <tbody>
            <tr v-for="v in vociZip" :key="v.nome">
              <td><input type="checkbox" class="checkbox-app" :checked="selezionatiZip.has(v.nome)" :id="`zip-${v.nome}`" :disabled="nonImportabile(v)" @change="alternaZip(v.nome)"></td>
              <td class="cella-descrizione"><label class="nome-file" :for="`zip-${v.nome}`">{{ v.nome }}</label></td>
              <td>{{ DESCRIZIONE_TIPO_ZIP[v.tipo] }}{{ v.codiceTipo ? ` (${v.codiceTipo})` : '' }}</td>
              <td class="cella-dettaglio">{{ v.anteprima ? `n.${v.anteprima.numero} del ${dataIt(v.anteprima.data)}` : v.motivo || '' }}<span v-if="v.avviso" class="avviso-duplicato"> · ⚠ {{ v.avviso }}: l'emissione di nuove fatture verrebbe bloccata</span></td>
            </tr>
          </tbody>
        </table>
        <button v-if="vociZip.length" class="btn btn-primary" :disabled="!selezionatiZip.size || analizzandoZip || importandoZip" @click="importaZip">
          {{ importandoZip ? 'Importo…' : `Importa ${selezionatiZip.size} file` }}
        </button>
        <pre v-if="erroreAnteprimaZip || esitoZip" class="badge-mono" style="white-space:pre-wrap">{{ erroreAnteprimaZip || esitoZip }}</pre>
      </div>
    </div>

    <div class="card" style="margin-top:16px" v-if="passoAttivo === 2">
      <div class="card-head"><h2>Pagamenti fatture</h2></div>
      <div class="card-body">
        <p class="note-legal">Riconosce la data di incasso dai movimenti dell'home banking.</p>
        <p v-if="erroreProposte" class="note-legal">Errore: {{ erroreProposte }}</p>
        <p class="note-legal">
          Del file caricato vengono inviati a Google Gemini <strong>solo i nomi delle colonne</strong>
          (es. "Data operazione", "Importo") per riconoscere automaticamente la struttura — mai righe,
          importi o causali reali. Il mapping viene salvato: lo stesso formato file non richiede una
          seconda chiamata a Gemini.
        </p>
        <FileDrop accept=".csv" label="Trascina il CSV o clicca per sfogliare" label-touch="Tocca per scegliere il CSV" style="margin-top:10px" :disabled="analizzandoPagamenti" @change="analizzaFilePagamenti" />
        <p v-if="analizzandoPagamenti" class="note-legal">Analisi in corso…</p>
        <p v-if="propostePagamenti.length" class="note-legal" style="margin-top:12px">
          Ogni movimento viene proposto per fatture con residuo sufficiente a coprirlo (anche pagamenti
          parziali/acconti). Una fattura è già selezionata solo se è l'unica con residuo uguale
          all'importo: negli altri casi la scegli tu. Nessun abbinamento viene registrato senza conferma esplicita.
        </p>

        <table v-if="propostePagamenti.length" class="data-table" style="margin-top:16px">
          <thead><tr><th>Data</th><th>Importo</th><th>Descrizione</th><th>Fattura</th><th></th></tr></thead>
          <tbody>
            <tr v-for="(p, i) in propostePagamenti" :key="i">
              <td>{{ dataIt(p.data) }}</td>
              <td>
                {{ formattaEuro(p.importo) }}
                <small v-if="daAccantonare(p.importo, Number(String(p.data).slice(0, 4))) != null" class="note-legal" style="display:block">da accantonare {{ formattaEuro(daAccantonare(p.importo, Number(String(p.data).slice(0, 4)))) }}</small>
              </td>
              <td class="cella-descrizione">{{ p.descrizione }}</td>
              <td>
                <span v-if="confermatiPagamenti.has(i)">✓ Registrato</span>
                <SelectField titolo="Fattura corrispondente" descrizione="Fattura a cui collegare questo pagamento" v-else-if="p.fattura || p.ambiguo" v-model="scelteFatturaPagamenti[i]" class="status">
                  <option value="">— seleziona fattura —</option>
                  <option v-for="f in fatturePerImporto(p.importo, p)" :key="chiaveFattura(f)" :value="chiaveFattura(f)">
                    N. {{ f.numero }} ({{ f.anno }}-{{ String(f.mese).padStart(2, '0') }}) — {{ nomeCliente(f.clienteId) }}
                  </option>
                </SelectField>
                <span v-else style="color:var(--muted)">Nessuna fattura corrispondente</span>
              </td>
              <td>
                <button v-if="!confermatiPagamenti.has(i) && (p.fattura || p.ambiguo)" type="button" class="btn btn-ok" :disabled="confermaInCorso || !scelteFatturaPagamenti[i]" @click="confermaPagamento(p, i)">Conferma</button>
              </td>
            </tr>
          </tbody>
        </table>
      </div>
    </div>

    <div class="card" style="margin-top:16px" v-if="passoAttivo === 3">
      <div class="card-head"><h2>Esporta backup dati</h2></div>
      <div class="card-body" style="display:flex;flex-direction:column;gap:10px">
        <p class="note-legal">Archivio cifrato di tutti i dati (timesheet, fatture, configurazione). Conserva la password: senza non è possibile ripristinare.</p>
        <div class="form-grid">
          <div class="field field-full full"><label>Password</label><input type="password" autocomplete="new-password" v-model="passwordEsporta"></div>
        </div>
        <button class="btn btn-primary" :disabled="!passwordEsporta || esportandoBackup" @click="esportaBackup">
          {{ esportandoBackup ? 'Esporto…' : 'Scarica backup' }}
        </button>
        <span v-if="esitoEsportaBackup" class="badge-mono">{{ esitoEsportaBackup }}</span>
      </div>
    </div>

    <div class="card" style="margin-top:16px" v-if="passoAttivo === 4">
      <div class="card-head"><h2>Ripristina da backup</h2></div>
      <div class="card-body" style="display:flex;flex-direction:column;gap:10px">
        <p class="note-legal">Sovrascrive i dati esistenti {{ capacita.piattaforma === 'desktop' ? 'su questa macchina' : 'su questo dispositivo' }} con quelli del backup.</p>
        <div class="form-grid">
          <div class="field field-full full">
            <label>File backup</label>
            <FileDrop accept=".tsbk" label="Trascina il file .tsbk o clicca per sfogliare" label-touch="Tocca per scegliere il file .tsbk" @change="files => fileBackup = files[0] ?? null" />
            <span v-if="fileBackup" class="badge-mono">{{ fileBackup.name }}</span>
          </div>
          <div class="field field-full full"><label>Password</label><input type="password" autocomplete="new-password" v-model="passwordRipristina"></div>
        </div>
        <div style="display:flex;align-items:center;gap:12px">
          <button class="btn btn-primary" :disabled="!fileBackup || !passwordRipristina || ripristinandoBackup" @click="ripristinaBackup">
            {{ ripristinandoBackup ? 'Ripristino…' : 'Ripristina backup' }}
          </button>
          <button class="btn btn-warn" v-if="serveRiavvio" :disabled="riavviando" @click="riavvia">{{ riavviando ? 'Riavvio…' : 'Riavvia app' }}</button>
        </div>
        <span v-if="esitoRipristinaBackup" class="badge-mono">{{ esitoRipristinaBackup }}</span>
      </div>
    </div>
  </div>
</template>

<style scoped>
.cella-descrizione { max-width: 260px; white-space: normal; word-break: break-word; }
/* Senza una larghezza minima, su schermi stretti il nome va a capo ogni pochi caratteri. */
.nome-file { display: inline-block; min-width: min(12rem, 36vw); }
table.data-table tbody td.cella-dettaglio { white-space: normal; }
</style>

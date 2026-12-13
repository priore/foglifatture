<script setup>
// Prima configurazione guidata: a chi apre l'app per la prima volta spiega perché serve, poi chiede il minimo (il primo cliente,
// i propri dati) e porta alla prima azione utile. Il timesheet è facoltativo: chi fattura soltanto lo dichiara al primo passo.
// Si apre solo se l'archivio è ancora senza fornitore, clienti e fatture e non è stata già chiusa; «Più tardi» la chiude per sempre
// (la card «Per iniziare» resta). Esc e clic fuori chiudono solo per questa sessione. Dove la shell ha già un benvenuto nativo, qui si parte dal primo passo.
import { ref, computed, watch, nextTick } from 'vue';
import { useRouter } from 'vue-router';
import ModuloPopup from './common/ModuloPopup.vue';
import { api } from '../services/api.js';
import { capacita } from '../composables/useCapacita.js';
import { sceltaPendente } from '../composables/useSceltaArchivio.js';
import { termini } from '../composables/useTermini.js';
import { clienteAttivoId, aggiornaGestioniClienti } from '../composables/useClienteAttivo.js';
import { aggiornaPerIniziare } from '../composables/aggiornaPerIniziare.js';
import { primaConfigurazioneDovuta, archivioGiaPieno, erroriCliente, erroriDati, leggiTariffa } from '../composables/primaConfigurazione.js';

const router = useRouter();
const fase = ref(null); // null chiusa | 'benvenuto' | 'cliente' | 'dati' | 'pronto'
const nome = ref('');
const gestione = ref('timesheet');
const tariffa = ref('');
const datiNome = ref('');
const partitaIva = ref('');
const errori = ref({});
const errore = ref('');
const inCorso = ref(false);
const clienteCreato = ref(null); // { id, gestione }
let valutata = false;

const medesimaPiattaforma = computed(() => capacita.piattaforma === 'desktop');
const pronta = computed(() => sceltaPendente.value === false && termini.value?.accettati === true);

async function valuta() {
  if (valutata) return;
  valutata = true;
  try {
    const [config, per] = await Promise.all([api.getConfig(), api.perIniziare()]);
    if (!primaConfigurazioneDovuta({ config, passi: per.passi }) || archivioGiaPieno(config)) return;
    fase.value = medesimaPiattaforma.value ? 'benvenuto' : 'cliente';
  } catch {
    // Senza lettura della configurazione non si propone nulla: nessun rischio di scrivere su un archivio non letto.  Nuova valutazione al prossimo avvio.
  }
}
watch(pronta, (v) => { if (v) valuta(); }, { immediate: true });
// Il focus va sul primo campo (o sul pulsante principale): Invio funziona subito e la tastiera non parte dal corpo della pagina.
watch(fase, async (f) => {
  if (!f) return;
  await nextTick();
  document.querySelector('.modulo-box input, .modulo-box .btn-ok')?.focus();
});

// Esc e clic fuori: si chiude per questa sessione, la guida si ripropone al prossimo avvio. Solo «Più tardi» la chiude per sempre.
// Dopo un errore il focus va al primo campo da correggere.
const focusPrimoErrore = async () => { await nextTick(); document.querySelector('.modulo-box [aria-invalid="true"]')?.focus(); };
const chiudiSessione = () => { fase.value = null; };

async function chiudiPerSempre() {
  fase.value = null;
  try { await api.saveConfig({ primaConfigurazioneChiusa: true }); } catch { /* si riproporrà al prossimo avvio */ }
  aggiornaPerIniziare();
}

// Ogni scrittura rilegge la configurazione: se l'archivio ha ricevuto dati nel frattempo, non si scrive sopra.
async function configAttuale() {
  const config = await api.getConfig();
  if (archivioGiaPieno(config) && !clienteCreato.value) { fase.value = null; return null; }
  return config;
}

async function salvaCliente() {
  errori.value = erroriCliente({ nome: nome.value, gestione: gestione.value, tariffa: tariffa.value });
  if (Object.keys(errori.value).length) return void focusPrimoErrore();
  inCorso.value = true; errore.value = '';
  try {
    const config = await configAttuale();
    if (!config) return;
    // Si compila il cliente vuoto che la configurazione crea da sola: nessuna seconda voce.
    const clienti = config.clienti.map((c, i) => (i === 0
      ? { ...c, attivo: true, denominazione: nome.value.trim(), gestione: gestione.value, ...(gestione.value === 'timesheet' ? { tariffaOraria: leggiTariffa(tariffa.value) } : {}) }
      : c));
    const salvata = await api.saveConfig({ clienti });
    const c = salvata.clienti[0];
    clienteCreato.value = { id: c.id, gestione: c.gestione };
    aggiornaGestioniClienti(salvata.clienti);
    fase.value = 'dati';
    aggiornaPerIniziare();
  } catch (e) {
    errore.value = e.message;
  } finally {
    inCorso.value = false;
  }
}

async function salvaDati() {
  errori.value = erroriDati({ nome: datiNome.value, partitaIva: partitaIva.value });
  if (Object.keys(errori.value).length) return void focusPrimoErrore();
  inCorso.value = true; errore.value = '';
  try {
    // Il fornitore può essere stato compilato nel frattempo (altro dispositivo): non si scrive sopra.
    const f = (await api.getConfig()).fornitore;
    if (f?.denominazione?.trim() || f?.partitaIva?.trim()) { fase.value = null; return; }
    await api.saveConfig({ fornitore: { denominazione: datiNome.value.trim(), partitaIva: partitaIva.value.trim() }, primaConfigurazioneChiusa: true });
    fase.value = 'pronto';
    aggiornaPerIniziare();
  } catch (e) {
    errore.value = e.message;
  } finally {
    inCorso.value = false;
  }
}

function vai(percorso) {
  const c = clienteCreato.value;
  if (c) { localStorage.setItem('clienteAttivoId', c.id); clienteAttivoId.value = c.id; }
  fase.value = null;
  router.push(percorso);
}
const primaAzione = computed(() => (clienteCreato.value?.gestione === 'fatture'
  ? { etichetta: 'Crea la prima fattura', percorso: '/fattura' }
  : { etichetta: 'Registra le ore', percorso: '/timesheet' }));

// Gruppo di scelta da tastiera: una sola tappa con Tab, le frecce passano da una voce all'altra.
const GESTIONI = ['timesheet', 'fatture'];
function frecce(e) {
  const verso = { ArrowDown: 1, ArrowRight: 1, ArrowUp: -1, ArrowLeft: -1 }[e.key];
  if (!verso) return;
  e.preventDefault();
  gestione.value = GESTIONI[(GESTIONI.indexOf(gestione.value) + verso + GESTIONI.length) % GESTIONI.length];
  nextTick(() => e.currentTarget.querySelector('[aria-checked="true"]')?.focus());
}

const PUNTI = [
  ['Ore e fatture', 'Registri le ore e crei la fattura elettronica.'],
  ['Invio e incassi', 'Mandi la fattura allo SDI e segni quando ti pagano.'],
  ['Scadenze', 'Vedi imposte stimate, F24 e cosa resta da fare.'],
];
</script>

<template>
  <ModuloPopup v-if="fase === 'benvenuto'" :titolo="`Benvenuto in ${capacita.nomeApp}`" come-form @invia="fase = 'cliente'" @chiudi="chiudiSessione">
    <p class="prima-testo">In due minuti sei pronto: aggiungi il tuo primo cliente e i tuoi dati, e puoi iniziare subito.</p>
    <p class="prima-nota">I dati sono conservati nell'archivio che scegli: l'app non ha server propri e li vedi solo tu. Servono a intestare ore e fatture nel modo giusto; il resto si imposta più avanti, quando serve.</p>
    <ul class="prima-punti">
      <li v-for="[titolo, testo] in PUNTI" :key="titolo"><strong>{{ titolo }}</strong><span>{{ testo }}</span></li>
    </ul>
    <p class="prima-nota">Puoi cambiare tutto dopo, in Impostazioni. Se preferisci rimandare, con «Più tardi» i passi restano in «Per iniziare».</p>
    <template #azioni>
      <button type="submit" class="btn btn-ok">Inizia</button>
      <button type="button" class="btn btn-warn" @click="chiudiPerSempre">Più tardi</button>
    </template>
  </ModuloPopup>

  <ModuloPopup v-else-if="fase === 'cliente'" titolo="Il tuo primo cliente" descrizione="Aggiungi la persona o l'azienda a cui fatturi. Bastano pochi dati." come-form @invia="salvaCliente" @chiudi="chiudiSessione">
    <p class="prima-passo">Passo 1 di 2</p>
    <label class="prima-campo" for="prima-cliente-nome">Nome del cliente</label>
    <input id="prima-cliente-nome" @input="delete errori.nome" v-model="nome" :aria-invalid="Boolean(errori.nome)" type="text" autocomplete="off" :class="{ 'campo-non-valido': errori.nome }" />
    <p v-if="errori.nome" class="prima-aiuto errore">{{ errori.nome }}</p>
    <p class="prima-aiuto">Come compare sulle tue fatture</p>
    <div class="prima-scelte" role="radiogroup" aria-label="Modo di lavorare con questo cliente" @keydown="frecce">
      <button type="button" role="radio" :aria-checked="gestione === 'timesheet'" :tabindex="gestione === 'timesheet' ? 0 : -1" class="prima-scelta" :class="{ attiva: gestione === 'timesheet' }" @click="gestione = 'timesheet'">
        <strong>Registro le ore</strong><span>Le ore si segnano nel timesheet e la fattura si calcola da sola.</span>
      </button>
      <button type="button" role="radio" :aria-checked="gestione === 'fatture'" :tabindex="gestione === 'fatture' ? 0 : -1" class="prima-scelta" :class="{ attiva: gestione === 'fatture' }" @click="gestione = 'fatture'">
        <strong>Faccio solo le fatture</strong><span>Nessun timesheet: l'importo si scrive a mano in ogni fattura.</span>
      </button>
    </div>
    <template v-if="gestione === 'timesheet'">
      <label class="prima-campo" for="prima-cliente-tariffa">Tariffa oraria (€)</label>
      <input id="prima-cliente-tariffa" @input="delete errori.tariffa" v-model="tariffa" :aria-invalid="Boolean(errori.tariffa)" type="text" inputmode="decimal" autocomplete="off" :class="{ 'campo-non-valido': errori.tariffa }" />
      <p v-if="errori.tariffa" class="prima-aiuto errore">{{ errori.tariffa }}</p>
      <p class="prima-aiuto">Puoi cambiarla in ogni momento</p>
    </template>
    <p v-if="errore" class="prima-aiuto errore" role="alert">{{ errore }}</p>
    <template #azioni>
      <button type="submit" class="btn btn-ok" :disabled="inCorso">Continua</button>
      <button type="button" class="btn btn-warn" @click="chiudiPerSempre">Più tardi</button>
    </template>
  </ModuloPopup>

  <ModuloPopup v-else-if="fase === 'dati'" titolo="I tuoi dati" descrizione="Compaiono su ogni fattura." come-form @invia="salvaDati" @chiudi="chiudiSessione">
    <p class="prima-passo">Passo 2 di 2</p>
    <label class="prima-campo" for="prima-dati-nome">Nome o ragione sociale</label>
    <input id="prima-dati-nome" @input="delete errori.nome" v-model="datiNome" :aria-invalid="Boolean(errori.nome)" type="text" autocomplete="name" :class="{ 'campo-non-valido': errori.nome }" />
    <p v-if="errori.nome" class="prima-aiuto errore">{{ errori.nome }}</p>
    <p class="prima-aiuto">Come compari sulle tue fatture</p>
    <label class="prima-campo" for="prima-dati-piva">Partita IVA</label>
    <input id="prima-dati-piva" @input="delete errori.partitaIva" v-model="partitaIva" :aria-invalid="Boolean(errori.partitaIva)" type="text" inputmode="numeric" autocomplete="off" :class="{ 'campo-non-valido': errori.partitaIva }" />
    <p v-if="errori.partitaIva" class="prima-aiuto errore">{{ errori.partitaIva }}</p>
    <p class="prima-aiuto">Undici cifre</p>
    <p class="prima-nota">Indirizzo e codice fiscale serviranno solo al primo download o invio di una fattura.</p>
    <p v-if="errore" class="prima-aiuto errore" role="alert">{{ errore }}</p>
    <template #azioni>
      <button type="submit" class="btn btn-ok" :disabled="inCorso">Continua</button>
      <button type="button" class="btn btn-warn" @click="chiudiPerSempre">Più tardi</button>
    </template>
  </ModuloPopup>

  <ModuloPopup v-else-if="fase === 'pronto'" titolo="Sei pronto" :descrizione="clienteCreato?.gestione === 'fatture' ? 'Hai un cliente e i tuoi dati. Puoi creare la tua prima fattura.' : 'Hai un cliente e i tuoi dati. Puoi cominciare a registrare le ore.'" @chiudi="fase = null">
    <p class="prima-nota">Per inviare una fattura serviranno la casella PEC e il backup: li trovi in «Per iniziare».</p>
    <template #azioni>
      <button type="button" class="btn btn-ok" @click="vai(primaAzione.percorso)">{{ primaAzione.etichetta }}</button>
      <button type="button" class="btn btn-blue" @click="vai('/dashboard')">Vai alla dashboard</button>
    </template>
  </ModuloPopup>
</template>

<style scoped>
.prima-testo { margin: 0 0 var(--gap-sm); color: var(--ink); font-size: var(--font-size-base); }
.prima-nota { margin: 0; font-size: var(--font-size-sm); color: var(--ink-soft); }
.prima-passo { margin: 0; font-size: var(--font-size-xs); color: var(--muted); }
.prima-campo { font-weight: 600; font-size: var(--font-size-sm); }
.prima-aiuto { margin: 0; font-size: var(--font-size-xs); color: var(--muted); }
.prima-aiuto.errore { color: var(--warn); }
.prima-punti { list-style: none; margin: var(--gap-sm) 0; padding: 0; display: flex; flex-direction: column; gap: var(--gap-sm); }
.prima-punti li { display: flex; flex-direction: column; font-size: var(--font-size-sm); color: var(--ink-soft); }
.prima-punti strong { color: var(--ink); }
.prima-scelte { display: flex; flex-direction: column; gap: var(--gap-sm); }
.prima-scelta { display: flex; flex-direction: column; gap: var(--gap-2xs); text-align: left; font: inherit; color: var(--ink); background: var(--ground); border: 1px solid var(--line); border-radius: var(--radius-lg); padding: var(--gap-md); cursor: pointer; }
.prima-scelta span { font-size: var(--font-size-sm); color: var(--ink-soft); }
.prima-scelta.attiva { border-color: var(--accent); background: var(--card); box-shadow: 0 0 0 1px var(--accent); }
.prima-scelta:focus-visible { outline: 2px solid var(--accent); outline-offset: 2px; }
</style>

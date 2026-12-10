<script setup>
import { annoSelezionato } from '../composables/useAnnoSelezionato.js';
import { meseSelezionato } from '../composables/useMeseSelezionato.js';
import { clienteAttivoId } from '../composables/useClienteAttivo.js';
// Schermata Timesheet: editor mensile + riepilogo + anteprima di stampa PDF.
import { ref, computed, watch, nextTick, onMounted, onBeforeUnmount } from 'vue';
import { onBeforeRouteLeave, useRouter } from 'vue-router';
import { chiediScelta, avvisa, richiesta as popupAperto } from '../composables/useConferma.js';
import MonthSwitcher from '../components/common/MonthSwitcher.vue';
import ListaPopup from '../components/common/ListaPopup.vue';
import StatoPagina from '../components/common/StatoPagina.vue';
import ClienteSwitcher from '../components/common/ClienteSwitcher.vue';
import TimesheetGrid from '../components/timesheet/TimesheetGrid.vue';
import TemplateStampa from '../components/common/TemplateStampa.vue';
import { registro } from '../registroEstensioni.js';
import { api } from '../services/api.js';
import { registraSalva } from '../composables/useScorciatoie.js';
import { calcolaTotaleMensile, calcolaOreGiorno, decimaleAHHmm, STATI_ASSENZA } from '../composables/useTimeCalculator.js';
import { esportaPdf, generaPdfBlob } from '../composables/usePdfExport.js';
import { inviaPdfEmail } from '../composables/useMailto.js';
import { preparaDatiTimesheet } from '../composables/useTemplateData.js';

const router = useRouter();
const anno = annoSelezionato;
const mese = meseSelezionato;
const giorni = ref([]);
const config = ref(null);
const clienteId = ref(null);
const salvando = ref(false);
const messaggioSalvataggio = ref('');
const anteprimaRef = ref(null);
const meseMinimo = ref(null);
const inviandoEmail = ref(false);
const esitoEmail = ref('');
const altroAperto = ref(false);

// Clienti "solo fatture" non hanno timesheet: esclusi dal selettore.
const clientiAttivi = computed(() => config.value?.clienti.filter(c => c.attivo && c.gestione !== 'fatture') ?? []);
const clienteCorrente = computed(() => clientiAttivi.value.find(c => c.id === clienteId.value) ?? null);

const totaleMensile = computed(() => calcolaTotaleMensile(giorni.value));
const giorniLavorati = computed(() => giorni.value.filter(g => calcolaOreGiorno(g) > 0).length);
const assenze = computed(() => giorni.value.filter(g => STATI_ASSENZA.includes(g.stato)).length);

const templateIdTimesheet = computed(() => clienteCorrente.value?.templateTimesheetId || 'timesheet-default');
const datiTimesheet = computed(() => {
  if (!config.value || !clienteCorrente.value || !giorni.value.length) return null;
  return preparaDatiTimesheet({
    anno: anno.value,
    mese: mese.value,
    giorni: giorni.value,
    consulente: config.value.fornitore.denominazione,
    localita: config.value.fornitore.comune,
    logoDataUrl: clienteCorrente.value.logoDataUrl,
    figura: clienteCorrente.value.figura,
    commessa: clienteCorrente.value.commessa,
    cliente: clienteCorrente.value.clientePdf,
    progetto: clienteCorrente.value.progetto,
  });
});

// Ore modificate e non ancora salvate: confronto con l'ultima copia caricata o salvata.
// `applicato` = anno/mese/cliente a cui appartengono le ore a video (il selettore può già essere altrove).
const copiaSalvata = ref(null);
const applicato = ref(null);
const revCaricata = ref(undefined); // revisione del file a cui si riferiscono le ore a video
const autosaveSospeso = ref(false); // dopo un errore o un conflitto annullato si riparte solo a mano
const erroreSalvataggio = ref('');
const modificato = computed(() => copiaSalvata.value !== null && JSON.stringify(giorni.value) !== copiaSalvata.value);

// Solo l'ultima richiesta conta: una risposta lenta di un mese precedente non sovrascrive quello attuale.
let ultimaRichiesta = 0;
const caricando = ref(false); // le ore a video stanno per essere sostituite: non si modificano né si salvano a mano
async function caricaTimesheet() {
  if (!clienteId.value) return;
  const mia = ++ultimaRichiesta;
  const coordinate = { anno: anno.value, mese: mese.value, clienteId: clienteId.value };
  caricando.value = true;
  try {
    const dati = await api.getTimesheet(coordinate.anno, coordinate.mese, coordinate.clienteId);
    if (mia !== ultimaRichiesta) return;
    giorni.value = dati.giorni;
    copiaSalvata.value = JSON.stringify(dati.giorni);
    revCaricata.value = dati.rev;
    applicato.value = coordinate;
    messaggioSalvataggio.value = '';
    autosaveSospeso.value = false;
    erroreSalvataggio.value = '';
  } catch (err) {
    if (mia !== ultimaRichiesta) return;
    // Il selettore torna al mese a video: le ore mostrate restano quelle del mese a cui appartengono.
    if (applicato.value) ripristinaSelettori();
    caricando.value = false;
    await avvisa(`Non riesco a caricare il timesheet: ${err.message}`, { titolo: 'Caricamento non riuscito' });
  } finally {
    if (mia === ultimaRichiesta) caricando.value = false;
  }
}

async function aggiornaMeseMinimo() {
  const mesi = await api.listMesiTimesheet();
  const mesiCliente = mesi.filter(m => m.clienteId === clienteId.value);
  meseMinimo.value = mesiCliente.length ? mesiCliente[0].chiave.slice(0, 7) : null;
}

// Salva le ore a video nel mese a cui appartengono (`applicato`), non in quello appena selezionato.
// Un solo salvataggio in volo: due PUT con la stessa revisione andrebbero in conflitto tra loro.
// Esito: true salvato (o scelte le ore già salvate), false non riuscito, null conflitto lasciato in sospeso.
let timerMessaggio = null;
let salvataggio = null;
function salvaTimesheet() {
  salvataggio ??= eseguiSalvataggio().finally(() => {
    salvataggio = null;
    programmaAutosave(); // ore digitate mentre si salvava
  });
  return salvataggio;
}
async function eseguiSalvataggio() {
  salvando.value = true;
  messaggioSalvataggio.value = '';
  erroreSalvataggio.value = '';
  clearTimeout(timerMessaggio);
  clearTimeout(timerAutosave);
  const c = applicato.value ?? { anno: anno.value, mese: mese.value, clienteId: clienteId.value };
  // La risposta vale solo se a video c'è ancora lo stesso mese e cliente.
  const aVideo = () => !applicato.value || applicato.value === c;
  let rev = revCaricata.value;
  try {
    for (;;) {
      // Copia presa prima dell'attesa: ore digitate mentre si salva restano «modificate».
      const istantanea = JSON.stringify(giorni.value);
      try {
        const salvato = await api.saveTimesheet(c.anno, c.mese, c.clienteId, giorni.value, rev);
        if (aVideo()) {
          copiaSalvata.value = istantanea;
          revCaricata.value = salvato.rev;
          autosaveSospeso.value = false;
        }
        break;
      } catch (err) {
        if (err.codice !== 'timesheet-conflitto') throw err;
        // Il popup è uno solo (con un'altra domanda aperta si aspetta) e a pagina chiusa non si chiede più nulla.
        if (popupAperto.value || smontato) {
          autosaveSospeso.value = true;
          return null;
        }
        const scelta = await chiediScelta(
          `Le tue: ${totaleMensile.value.toFixed(1)} h · Salvate: ${(err.attuale?.riepilogo?.totaleOreDecimale ?? 0).toFixed(1)} h`,
          { titolo: 'Ore cambiate altrove', ok: 'Tieni le mie', alternativa: 'Usa quelle salvate' },
        );
        if (scelta === 'ok') {
          rev = err.attuale?.rev ?? 0;
          continue;
        }
        if (scelta === 'alternativa') {
          if (!err.attuale) await caricaTimesheet();
          else if (aVideo()) {
            giorni.value = err.attuale.giorni;
            copiaSalvata.value = JSON.stringify(err.attuale.giorni);
            revCaricata.value = err.attuale.rev;
            autosaveSospeso.value = false;
          }
          // Se a video non sono arrivate le ore salvate resta tutto in sospeso: chi chiama non deve procedere.
          if (!modificato.value) return true;
          autosaveSospeso.value = true;
          return null;
        }
        autosaveSospeso.value = true;
        return null;
      }
    }
    messaggioSalvataggio.value = 'Salvato';
    timerMessaggio = setTimeout(() => (messaggioSalvataggio.value = ''), 2500);
    await aggiornaMeseMinimo().catch(() => {}); // le ore sono già salvate: un errore qui non le rende «non salvate»
    return true;
  } catch (err) {
    autosaveSospeso.value = true;
    erroreSalvataggio.value = err.message; // resta finché non si riprova
    return false;
  } finally {
    salvando.value = false;
  }
}

// Salvataggio automatico dopo una pausa. Il timer ricorda il mese in cui è partito: non salva mai in un altro.
let timerAutosave = null;
let smontato = false;
function programmaAutosave() {
  clearTimeout(timerAutosave);
  if (smontato) return;
  const c = applicato.value;
  timerAutosave = setTimeout(() => {
    if (c !== applicato.value || !modificato.value || salvando.value || autosaveSospeso.value || inRisoluzione) return;
    if (popupAperto.value) return programmaAutosave(); // il popup è uno solo: non si sovrascrive una domanda aperta
    salvaTimesheet();
  }, 1500);
}
watch(giorni, programmaAutosave, { deep: true });
onBeforeUnmount(() => {
  smontato = true;
  clearTimeout(timerAutosave);
  clearTimeout(timerMessaggio);
});

async function esporta() {
  await esportaPdf(anteprimaRef.value.contentDocument().body, `timesheet-${anno.value}-${String(mese.value).padStart(2, '0')}.pdf`);
}

function esportaVms() {
  window.open(api.urlExportVms(anno.value, mese.value, clienteId.value), '_blank');
}

async function inviaEmail() {
  inviandoEmail.value = true;
  esitoEmail.value = '';
  try {
    const pdfBlob = await generaPdfBlob(anteprimaRef.value.contentDocument().body);
    const nomeFile = `timesheet-${anno.value}-${String(mese.value).padStart(2, '0')}.pdf`;
    const oggetto = `Timesheet ${String(mese.value).padStart(2, '0')}/${anno.value}`;
    const corpo = `Buongiorno,\n\nin allegato il timesheet relativo al mese di ${String(mese.value).padStart(2, '0')}/${anno.value}.\n\nCordiali saluti.`;
    const emailDest = clienteCorrente.value.email;
    const risultato = await inviaPdfEmail(pdfBlob, nomeFile, emailDest, oggetto, corpo, { tipo: 'timesheet', anno: anno.value, mese: mese.value, clienteId: clienteId.value });
    esitoEmail.value = risultato.messaggio ?? (risultato.modalita === 'mail-app-mac'
      ? 'Bozza aperta in Mail con allegato pronto'
      : 'PDF salvato e rivelato nel file manager: trascinalo nella mail appena aperta');
  } catch (err) {
    esitoEmail.value = `Errore: ${err.message}`;
  } finally {
    inviandoEmail.value = false;
  }
}

// Ultimo cliente selezionato persistito in localStorage (stesso pattern del tema in
// AppSidebar.vue), ripristinato al prossimo accesso; fallback al primo cliente attivo
// se il valore salvato non corrisponde più a un cliente attivo esistente.
function inizializzaClienteId() {
  const salvato = localStorage.getItem('clienteAttivoId');
  clienteId.value = clientiAttivi.value.some(c => c.id === salvato)
    ? salvato
    : clientiAttivi.value[0]?.id ?? null;
}
watch(clienteId, (id) => { if (id) { localStorage.setItem('clienteAttivoId', id); clienteAttivoId.value = id; } });

// Prima di lasciare il mese, il cliente o la pagina le ore si salvano da sole; si chiede cosa fare solo se non riesce.
// Risolve true se si può procedere (salvato o scartato), false se si resta.
let inRisoluzione = false;
async function risolviModifiche() {
  if (!modificato.value && !salvataggio) return true;
  if (inRisoluzione) return false; // una sola domanda alla volta, per qualunque chiamante
  inRisoluzione = true;
  try {
    if (salvataggio && (await salvataggio) === null) return false;
    while (modificato.value) { // di nuovo se si è digitato durante il salvataggio
      const esito = await salvaTimesheet();
      if (esito === null) return false;
      if (!esito) return await chiediEAgisci();
    }
    return true;
  } finally {
    inRisoluzione = false;
  }
}
async function chiediEAgisci() {
  const scelta = await chiediScelta('Le ore di questo mese non sono state salvate.', { titolo: 'Modifiche non salvate', ok: 'Salva', alternativa: 'Scarta', annulla: 'Annulla' });
  if (scelta === 'alternativa') return true;
  if (scelta === 'ok') {
    const esito = await salvaTimesheet();
    if (esito) return true;
    if (esito === false) await avvisa('Salvataggio non riuscito: le ore restano a video, riprova.', { titolo: 'Errore di salvataggio' });
  }
  return false;
}

let ripristino = false;
async function ripristinaSelettori() {
  ripristino = true;
  ({ anno: anno.value, mese: mese.value, clienteId: clienteId.value } = applicato.value);
  await nextTick();
  ripristino = false;
}
watch([anno, mese, clienteId], async () => {
  if (ripristino) return;
  if (applicato.value && (modificato.value || salvataggio)) {
    // Con il popup già aperto un altro cambio non fa nulla: l'esito vale per la destinazione più recente.
    if (inRisoluzione) return;
    if (!(await risolviModifiche())) return ripristinaSelettori();
  }
  await caricaTimesheet();
});
let uscitaConfermata = false; // «Crea fattura» ha già risolto le ore non salvate: la guardia non chiede una seconda volta
onBeforeRouteLeave(() => uscitaConfermata || risolviModifiche());

// «Crea fattura»: le ore vanno salvate (o scartate, a scelta) prima di aprire la fattura dello stesso cliente e mese.
const motivoNoFattura = computed(() => {
  if (!clienteCorrente.value) return 'Scegli un cliente per creare la fattura.';
  if (!(totaleMensile.value > 0)) return 'Registra delle ore in questo mese per creare la fattura.';
  return '';
});
let creando = false;
async function creaFattura() {
  if (motivoNoFattura.value || creando) return; // un doppio clic non apre due domande
  creando = true;
  try {
    if (!(await risolviModifiche())) return;
    if (modificato.value) await caricaTimesheet(); // «Scarta»: tornano a video le ore salvate, che sono quelle che la fattura userà
    if (motivoNoFattura.value) return; // senza ore salvate non si apre la fattura: il motivo resta visibile
    uscitaConfermata = true;
    let partita = false;
    try {
      partita = !(await router.push({ path: '/fattura', query: { anno: anno.value, mese: mese.value, cliente: clienteId.value } }));
    } finally {
      if (!partita) uscitaConfermata = false; // navigazione fallita o rifiutata: si resta qui e la guardia torna attiva
    }
  } finally {
    creando = false;
  }
}
const avvisaUscita = (e) => { if (modificato.value) { e.preventDefault(); e.returnValue = ''; } };
window.addEventListener('beforeunload', avvisaUscita);
onBeforeUnmount(() => window.removeEventListener('beforeunload', avvisaUscita));
// ⌘S / Ctrl+S: stesse condizioni del pulsante «Salva».
let togliSalva = null;
onMounted(() => { togliSalva = registraSalva(() => {
  if (salvando.value || caricando.value || !applicato.value) return false;
  salvaTimesheet();
  return true;
}); });
onBeforeUnmount(() => togliSalva?.());
onMounted(async () => {
  config.value = await api.getConfig();
  inizializzaClienteId();
  await caricaTimesheet();
  await aggiornaMeseMinimo();
});
</script>

<template>
  <div class="timesheet-pagina">
    <div class="page-head">
      <div>
        <h1>Timesheet — {{ mese }}/{{ anno }}</h1>
        <p>Pianificazione mensile ore, replica struttura foglio aziendale</p>
      </div>
    </div>
    <div class="cliente-row" v-if="clientiAttivi.length">
      <ClienteSwitcher v-model="clienteId" :clienti="clientiAttivi" />
    </div>
    <div class="actions timesheet-azioni" style="margin-bottom:16px">
      <MonthSwitcher v-model:anno="anno" v-model:mese="mese" :mese-minimo="meseMinimo" />
      <button class="btn" :class="autosaveSospeso && modificato ? 'btn-warn' : 'btn-ok'" :disabled="salvando || caricando || !applicato" @click="salvaTimesheet">
        {{ salvando ? 'Salvo…' : (autosaveSospeso && modificato ? 'Non salvato · Riprova' : (messaggioSalvataggio || 'Salva')) }}
      </button>
      <button class="btn btn-blue" @click="esporta"><span class="lbl-esteso">Esporta PDF</span><span class="lbl-breve">PDF</span></button>
      <button class="btn btn-blue" :disabled="!clienteCorrente?.email || inviandoEmail" @click="inviaEmail">
        <template v-if="inviandoEmail">Preparo…</template><template v-else><span class="lbl-esteso">Invia email al cliente</span><span class="lbl-breve">Email</span></template>
      </button>
      <button class="btn btn-primary" :disabled="Boolean(motivoNoFattura) || salvando" :title="motivoNoFattura" aria-label="Crea fattura" @click="creaFattura"><span class="lbl-esteso">Crea fattura</span><span class="lbl-breve">Fattura</span></button>
      <button class="btn btn-blue" @click="altroAperto = true">Altro</button>
      <ListaPopup
        v-if="altroAperto" titolo="Altro" descrizione="Altre azioni sul timesheet"
        :voci="[{ value: 'vms', label: giorni.length ? 'Esporta CSV per import VMS' : 'Esporta CSV per import VMS (nessuna ora registrata)', disabled: !giorni.length }]"
        @conferma="altroAperto = false; esportaVms()" @chiudi="altroAperto = false"
      />
    </div>
    <p v-if="motivoNoFattura && config" class="note-legal riga-esito">{{ motivoNoFattura }}</p>
    <p v-if="erroreSalvataggio && modificato" class="badge-mono riga-esito" role="alert">Salvataggio non riuscito: {{ erroreSalvataggio }}</p>
    <p v-if="esitoEmail" class="badge-mono riga-esito">{{ esitoEmail }}</p>
    <StatoPagina v-if="config && !clientiAttivi.length" vuoto="Non c'è ancora nessun cliente attivo: aggiungine uno per registrare le ore." azione="Aggiungi il primo cliente" verso="/clienti" />

    <div class="summary-row">
      <div class="stat accent"><div class="label">Ore lavorate</div><div class="value">{{ totaleMensile.toFixed(1) }}</div></div>
      <div class="stat"><div class="label">Giorni lavorativi</div><div class="value">{{ giorniLavorati }}</div></div>
      <div class="stat"><div class="label">Assenze</div><div class="value">{{ assenze }}</div></div>
      <div class="stat ok"><div class="label">Totale HH:mm</div><div class="value">{{ decimaleAHHmm(totaleMensile) }}</div></div>
    </div>

    <div class="card" v-if="giorni.length" :inert="caricando || undefined">
      <div class="card-head"><h2>Griglia giornaliera</h2><span class="badge-mono">{{ giorni.length }} giorni</span></div>
      <div class="card-body griglia-scorrevole">
        <component :is="registro.timesheetGriglia || TimesheetGrid" :giorni="giorni" v-bind="registro.timesheetGriglia ? { anno, mese } : {}" />
      </div>
    </div>

    <div class="card anteprima-stampa" v-if="config && clienteCorrente && giorni.length">
      <div class="card-head"><h2>Anteprima stampa PDF</h2><span class="badge-mono">replica foglio Excel aziendale</span></div>
      <div class="card-body" style="min-width:0">
        <TemplateStampa v-if="datiTimesheet" ref="anteprimaRef" :template-id="templateIdTimesheet" :dati="datiTimesheet" />
      </div>
    </div>
  </div>
</template>

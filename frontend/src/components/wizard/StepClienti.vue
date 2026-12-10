<script setup>
import { chiediConferma, avvisa } from '../../composables/useConferma.js';
import SelectField from '../common/SelectField.vue';
import { ref, computed, onMounted } from 'vue';
import { api } from '../../services/api.js';
import StepCliente from './StepCliente.vue';
import TemplateGrid from './TemplateGrid.vue';
import { iniziale, inizialiDi } from '../../composables/useIniziali.js';

const props = defineProps({ modelValue: { type: Array, required: true } });
const emit = defineEmits(['salva-subito']);

const ricerca = ref('');
const lettera = ref('');
const SOGLIA_INIZIALI = 8; // stessa soglia delle liste a popup (ListaPopup)
const clientiAttivi = computed(() => props.modelValue.filter((c) => c.attivo));
const iniziali = computed(() => inizialiDi(clientiAttivi.value.map((c) => c.denominazione)));
const clientiFiltrati = computed(() => {
  const q = ricerca.value.trim().toLowerCase();
  // Se l'ultimo cliente di quella lettera viene disattivato/eliminato il filtro non resta orfano.
  const l = iniziali.value.includes(lettera.value) ? lettera.value : '';
  if (!q && !l) return clientiAttivi.value;
  return clientiAttivi.value.filter((c) => (!l || iniziale(c.denominazione) === l)
    && (!q || (c.denominazione || '').toLowerCase().includes(q)));
});

// Tracciato per id cliente, non per indice posizionale: con la ricerca attiva l'indice
// nell'elenco filtrato cambia a ogni digitazione, un Set di indici aprirebbe/chiuderebbe
// pannelli sbagliati.
const aperti = ref(new Set(props.modelValue[0] ? [props.modelValue[0].id] : []));
function toggleAperto(id) {
  aperti.value.has(id) ? aperti.value.delete(id) : aperti.value.add(id);
  aperti.value = new Set(aperti.value);
}

function aggiungiCliente() {
  const nuovo = {
    id: crypto.randomUUID(), attivo: true,
    denominazione: '', indirizzo: '', cap: '', comune: '', provincia: '',
    partitaIva: '', codiceDestinatarioSdi: '', logoDataUrl: '', tariffaOraria: 0, gestione: 'timesheet',
    email: '', emailFattura: '',
    figura: '', commessa: '', clientePdf: '', progetto: '',
  };
  props.modelValue.push(nuovo);
  ricerca.value = '';
  aperti.value = new Set([nuovo.id]);
}

// Cancellazione logica (attivo:false), mai rimozione dall'array: le fatture/timesheet
// storici del cliente restano risolvibili. Doppia conferma perché è comunque un'azione
// che toglie il cliente da tutti i selettori attivi dell'app.
async function disattivaCliente(cliente) {
  if (props.modelValue.filter((c) => c.attivo).length <= 1) {
    await avvisa('Deve restare sempre almeno un cliente attivo.', { titolo: 'Disattiva cliente' });
    return;
  }
  if (!(await chiediConferma(`Disattivare "${cliente.denominazione || 'questo cliente'}"? Rimane nello storico ma sparisce dai selettori.`, { titolo: 'Disattiva cliente', ok: 'Disattiva' }))) return;
  if (!(await chiediConferma('Confermi? Potrai riattivarlo in qualsiasi momento da "Clienti disattivati".', { titolo: 'Disattiva cliente', ok: 'Disattiva' }))) return;
  cliente.attivo = false;
}

// Id dei clienti con fatture, numeri o timesheet compilati: per loro «Elimina» resta disattivato.
const conDati = ref(new Set());
onMounted(async () => {
  try { conDati.value = new Set(await api.clientiConDati()); } catch { /* il server rifiuta comunque l'eliminazione */ }
});
const titoloElimina = (cliente) => (conDati.value.has(cliente.id)
  ? 'Ha fatture o timesheet associati: si può solo disattivare'
  : 'Elimina definitivamente il cliente');

async function eliminaClienteDef(cliente) {
  if (!(await chiediConferma(`Eliminare definitivamente "${cliente.denominazione || 'questo cliente'}"? Non ha dati associati e l'operazione non si può annullare.`, { titolo: 'Elimina cliente', ok: 'Elimina' }))) return;
  try {
    await api.eliminaCliente(cliente.id);
  } catch (err) {
    await avvisa(err.message, { titolo: 'Elimina cliente' });
    return;
  }
  props.modelValue.splice(props.modelValue.indexOf(cliente), 1);
}

function riattivaCliente(cliente) {
  cliente.attivo = true;
}
</script>

<template>
  <div>
    <div style="display:flex;gap:10px;margin-bottom:16px">
      <button type="button" class="btn btn-ok" @click="aggiungiCliente">+ Aggiungi cliente</button>
      <input
        v-if="modelValue.filter(c => c.attivo).length > 1"
        type="search" v-model="ricerca" placeholder="Cerca cliente…"
        class="clienti-cerca-input"
      >
    </div>

    <div v-if="clientiAttivi.length > SOGLIA_INIZIALI" class="lista-iniziali clienti-iniziali" role="group" aria-label="Filtra per iniziale">
      <button v-for="l in iniziali" :key="l" type="button" class="lista-iniziale" :class="{ attiva: l === lettera }" :aria-pressed="l === lettera" @click="lettera = lettera === l ? '' : l">{{ l }}</button>
    </div>

    <p v-if="(ricerca || lettera) && !clientiFiltrati.length" class="note-legal">Nessun cliente trovato.</p>

    <div v-for="cliente in clientiFiltrati" :key="cliente.id" class="card" style="margin-bottom:12px">
      <div
        class="card-head testa-cliente" style="cursor:pointer;display:flex;justify-content:space-between;align-items:center"
        role="button" tabindex="0" :aria-expanded="aperti.has(cliente.id)"
        @click="toggleAperto(cliente.id)"
        @keydown.enter="toggleAperto(cliente.id)"
        @keydown.space.prevent="toggleAperto(cliente.id)"
      >
        <h3 class="titolo-cliente"><span class="chevron-cliente solo-compatto" :class="{ aperto: aperti.has(cliente.id) }" aria-hidden="true">›</span>{{ cliente.denominazione || 'Nuovo cliente' }}</h3>
        <span class="azioni-cliente">
          <button type="button" class="btn btn-warn" @click.stop="disattivaCliente(cliente)">Disattiva</button>
          <button type="button" class="btn btn-warn" :disabled="conDati.has(cliente.id)" :title="titoloElimina(cliente)" @click.stop="eliminaClienteDef(cliente)">Elimina</button>
        </span>
      </div>
      <div class="card-body" v-show="aperti.has(cliente.id)">
        <div class="sub-cards">
        <StepCliente v-model="modelValue[modelValue.indexOf(cliente)]" />
        <section class="card" style="margin-bottom:0">
          <div class="card-head"><h2>Gestione e tariffa</h2></div>
          <div class="card-body">
          <div class="field">
            <label>Gestione cliente</label>
            <SelectField titolo="Gestione cliente" descrizione="Cosa si gestisce per questo cliente" v-model="cliente.gestione">
              <option value="timesheet">Timesheet e fatture (importo calcolato o libero)</option>
              <option value="fatture">Solo fatture (importo libero)</option>
            </SelectField>
          </div>
          <div class="field" style="margin-top:12px" v-if="cliente.gestione !== 'fatture'">
            <label>Tariffa oraria (€)</label>
            <input type="number" step="0.01" v-model.number="cliente.tariffaOraria">
          </div>
        </div>
   </section>
        <section class="card" style="margin-bottom:0">
          <div class="card-head"><h2>Email</h2></div>
          <div class="card-body">
          <div class="field">
            <label>Email per timesheet</label>
            <input type="text" v-model="cliente.email" placeholder="destinatario1@esempio.it, destinatario2@esempio.it">
            <small class="note-legal">Una o più email separate da virgola per l'invio del timesheet. Se "Email per fattura" è vuota, viene usata anche per le fatture.</small>
          </div>
          <div class="field" style="margin-top:12px">
            <label>Email per fattura <span style="opacity:0.6">(opzionale)</span></label>
            <input type="text" v-model="cliente.emailFattura" placeholder="es. amministrazione@azienda.it, acquisti@azienda.it">
            <small class="note-legal">Se compilato, usa questi indirizzi per l'invio della fattura invece dell'email timesheet.</small>
          </div>
        </div>
   </section>
        <section class="card" style="margin-bottom:0">
          <div class="card-head"><h2>Pagamento e fatturazione</h2></div>
          <div class="card-body">
          <div class="riga-campi">
            <div class="field" style="flex:1">
              <label>Modalità di pagamento</label>
              <SelectField titolo="Modalità di pagamento" descrizione="Come il cliente paga le fatture" v-model="cliente.modalitaPagamento">
                <option value="">Predefinita (Impostazioni)</option>
                <option value="MP05">Bonifico</option>
                <option value="MP19">Addebito diretto SEPA</option>
                <option value="MP08">Carta di pagamento</option>
                <option value="MP02">Assegno</option>
                <option value="MP01">Contanti</option>
                <option value="BTC">Bitcoin (indirizzo dal primo wallet in Fornitore)</option>
              </SelectField>
            </div>
            <div class="field" style="flex:1">
              <label>Giorni di scadenza</label>
              <input type="number" min="0" v-model.number="cliente.giorniScadenza" placeholder="Predefiniti">
            </div>
          </div>
          <div class="field" style="margin-top:12px">
            <div style="display:flex;align-items:center;gap:8px">
              <input :id="`btc-abilitato-${cliente.id}`" type="checkbox" v-model="cliente.pagamentoBtc" class="checkbox-app">
              <label :for="`btc-abilitato-${cliente.id}`" style="margin:0">₿ Ammetti pagamento in Bitcoin</label>
            </div>
            <small class="note-legal">Aggiunge la dicitura sotto in fattura e XML FatturaPA, alla generazione. Non obbliga il cliente: resta comunque possibile pagare a bonifico.</small>
          </div>
          <div class="field" v-if="cliente.pagamentoBtc" style="margin-top:8px">
            <label>Testo della clausola</label>
            <textarea v-model="cliente.causaleBtc" rows="2" placeholder="Criterio di cambio da concordare col cliente" style="resize:vertical;font-family:inherit"></textarea>
          </div>
          <div class="field" style="margin-top:12px">
            <label>Rivalsa INPS 4%</label>
            <SelectField titolo="Rivalsa INPS" descrizione="Override sull'impostazione del fornitore" v-model="cliente.rivalsaInps">
              <option :value="null">Predefinita (Impostazioni fornitore)</option>
              <option :value="true">Attiva per questo cliente</option>
              <option :value="false">Disattiva per questo cliente</option>
            </SelectField>
            <small class="note-legal">Override sull'impostazione globale rivalsa INPS. Da concordare col cliente. La rivalsa concorre al totale del documento ai fini dell'imposta di bollo.</small>
          </div>
        </div>
   </section>
        <section class="card sezione-template" style="margin-bottom:0">
          <div class="card-head"><h2>Template</h2></div>
          <div class="card-body">
          <div class="riga-campi">
            <div class="field" style="flex:1">
              <label>Template fattura</label>
              <TemplateGrid v-model="cliente.templateFatturaId" tipo="fattura" fallback-id="fattura-default" @update:model-value="emit('salva-subito')" />
            </div>
            <div class="field" style="flex:1">
              <label>Template timesheet</label>
              <TemplateGrid v-model="cliente.templateTimesheetId" tipo="timesheet" fallback-id="timesheet-default" @update:model-value="emit('salva-subito')" />
            </div>
          </div>
        </div>
   </section>
        </div>
        <div class="azioni-cliente-piede">
          <button type="button" class="btn btn-warn" @click="disattivaCliente(cliente)">Disattiva</button>
          <button type="button" class="btn btn-warn" :disabled="conDati.has(cliente.id)" :title="titoloElimina(cliente)" @click="eliminaClienteDef(cliente)">Elimina</button>
        </div>
      </div>
    </div>

    <details v-if="modelValue.some(c => !c.attivo)" style="margin-top:20px">
      <summary>Clienti disattivati</summary>
      <div v-for="cliente in modelValue.filter(c => !c.attivo)" :key="cliente.id" style="display:flex;justify-content:space-between;align-items:center;padding:8px 0">
        <span>{{ cliente.denominazione || 'Cliente senza nome' }}</span>
        <span class="azioni-cliente">
          <button type="button" class="btn btn-ok" @click="riattivaCliente(cliente)">Riattiva</button>
          <button type="button" class="btn btn-warn" :disabled="conDati.has(cliente.id)" :title="titoloElimina(cliente)" @click="eliminaClienteDef(cliente)">Elimina</button>
        </span>
      </div>
    </details>
  </div>
</template>

<style scoped>
/* Spazio stretto: i pulsanti vanno sotto il nome, che non si spezza parola per parola. */
.testa-cliente { flex-wrap: wrap; gap: var(--gap-sm); }
.azioni-cliente { display: flex; gap: 8px; margin-left: auto; }
.titolo-cliente { margin: 0; }
.clienti-iniziali { margin: 0 0 16px; }
.clienti-cerca-input {
  flex: 1; border: 1px solid var(--line); border-radius: var(--radius-md);
  padding: 9px 11px; font-size: var(--font-size-base); background: var(--ground); color: var(--ink);
}
</style>

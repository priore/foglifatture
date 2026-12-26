<script setup>
import SelectField from '../common/SelectField.vue';
import { computed, onMounted, ref } from 'vue';
import LogoUpload from './LogoUpload.vue';
import { pivaValida, codiceSdiValido } from '../../composables/useValidazioneFiscale.js';
import { api } from '../../services/api.js';
import { renderMarkdown } from '../../composables/useMarkdown.js';

const props = defineProps({ modelValue: { type: Object, required: true } });

onMounted(() => {
  if (!props.modelValue.paese) props.modelValue.paese = 'IT';
  if (!props.modelValue.tipo) props.modelValue.tipo = 'azienda';
});

const clienteEstero = computed(() => (props.modelValue.paese ?? 'IT').toUpperCase() !== 'IT');
const partitaIvaOk = computed(() => {
  if (clienteEstero.value) return /^[0-9A-Za-z]{1,28}$/.test(props.modelValue.partitaIva ?? '');
  return pivaValida(props.modelValue.partitaIva);
});
const codiceSdiOk = computed(() => {
  if (clienteEstero.value) return true; // XXXXXXX è fisso per gli esteri
  return codiceSdiValido(props.modelValue.codiceDestinatarioSdi);
});
const mostraServizi7Sep = computed(() =>
  clienteEstero.value &&
  (props.modelValue.tipo ?? 'azienda') === 'privato' &&
  !['AT','BE','BG','CY','CZ','DE','DK','EE','ES','FI','FR','GR','HR','HU','IE','LT','LU','LV','MT','NL','PL','PT','RO','SE','SI','SK'].includes((props.modelValue.paese ?? 'IT').toUpperCase())
);

const spiegaSeptiesInCorso = ref(false);
const popupAI = ref(null); // { titolo, testo }

async function aiutamiCapire7Septies() {
  spiegaSeptiesInCorso.value = true;
  try {
    // descrizioneAttivita non è disponibile in StepCliente (è in StepFornitore);
    // si passa undefined: l'AI risponde in modo generico.
    const r = await api.spiegaSepties(undefined);
    popupAI.value = { titolo: 'Art. 7-septies DPR 633/72 — Spiegazione AI', testo: r.spiegazione };
  } catch (err) {
    popupAI.value = { titolo: 'Spiegazione AI', testo: err.message };
  } finally {
    spiegaSeptiesInCorso.value = false;
  }
}
</script>

<template>
  <div class="sub-cards">
   <section class="card" style="margin-bottom:0">
    <div class="card-head"><h2>Anagrafica e fiscalità</h2></div>
    <div class="card-body">
    <div class="form-grid">
    <div class="field full"><LogoUpload v-model="modelValue.logoDataUrl" etichetta="Logo per la stampa PDF del Timesheet" /></div>
    <div class="field field-full full"><label>Denominazione</label><input v-model="modelValue.denominazione"></div>
    <div class="field">
      <label>Partita IVA / identificativo fiscale</label>
      <input v-model="modelValue.partitaIva" :class="{ 'campo-non-valido': !partitaIvaOk }" :placeholder="clienteEstero ? 'es. DE123456789' : '11 cifre'">
      <small v-if="!partitaIvaOk" class="nota-errore">{{ clienteEstero ? 'Max 28 caratteri alfanumerici.' : 'Deve essere di 11 cifre numeriche.' }}</small>
    </div>
    <div class="field">
      <label>Codice destinatario SDI</label>
      <input v-if="!clienteEstero" v-model="modelValue.codiceDestinatarioSdi" :class="{ 'campo-non-valido': !codiceSdiOk }" placeholder="7 caratteri, es. 0000000">
      <input v-else value="XXXXXXX" disabled>
      <small v-if="!codiceSdiOk" class="nota-errore">Deve essere di 7 caratteri alfanumerici (6 per la Pubblica Amministrazione).</small>
      <small v-if="!clienteEstero && modelValue.codiceDestinatarioSdi?.trim().length === 6" class="note-legal">Codice di un ufficio della Pubblica Amministrazione: il formato fattura PA non è supportato, emissione, XML e invio restano bloccati.</small>
      <small v-if="clienteEstero" class="note-legal" style="margin-top:4px">Per clienti esteri il codice destinatario è XXXXXXX (specifiche FatturaPA 1.9.1).</small>
    </div>

    <!-- Paese e tipo cliente -->
    <div class="field">
      <label>Paese</label>
      <SelectField titolo="Paese" descrizione="Nazione della sede del cliente" :model-value="modelValue.paese || 'IT'" @change="modelValue.paese = $event">
        <option value="IT">IT — Italia</option>
        <option disabled>── UE ──</option>
        <option value="AT">AT — Austria</option>
        <option value="BE">BE — Belgio</option>
        <option value="BG">BG — Bulgaria</option>
        <option value="CY">CY — Cipro</option>
        <option value="CZ">CZ — Repubblica Ceca</option>
        <option value="DE">DE — Germania</option>
        <option value="DK">DK — Danimarca</option>
        <option value="EE">EE — Estonia</option>
        <option value="ES">ES — Spagna</option>
        <option value="FI">FI — Finlandia</option>
        <option value="FR">FR — Francia</option>
        <option value="GR">GR — Grecia</option>
        <option value="HR">HR — Croazia</option>
        <option value="HU">HU — Ungheria</option>
        <option value="IE">IE — Irlanda</option>
        <option value="LT">LT — Lituania</option>
        <option value="LU">LU — Lussemburgo</option>
        <option value="LV">LV — Lettonia</option>
        <option value="MT">MT — Malta</option>
        <option value="NL">NL — Paesi Bassi</option>
        <option value="PL">PL — Polonia</option>
        <option value="PT">PT — Portogallo</option>
        <option value="RO">RO — Romania</option>
        <option value="SE">SE — Svezia</option>
        <option value="SI">SI — Slovenia</option>
        <option value="SK">SK — Slovacchia</option>
        <option disabled>── Extra-UE ──</option>
        <option value="GB">GB — Regno Unito</option>
        <option value="CH">CH — Svizzera</option>
        <option value="NO">NO — Norvegia</option>
        <option value="US">US — Stati Uniti</option>
        <option value="CA">CA — Canada</option>
        <option value="AU">AU — Australia</option>
        <option value="JP">JP — Giappone</option>
        <option value="CN">CN — Cina</option>
        <option value="IN">IN — India</option>
        <option value="BR">BR — Brasile</option>
        <option value="SG">SG — Singapore</option>
        <option value="AE">AE — Emirati Arabi</option>
        <option value="IL">IL — Israele</option>
        <option value="MX">MX — Messico</option>
        <option value="NZ">NZ — Nuova Zelanda</option>
        <option value="ZA">ZA — Sudafrica</option>
        <option value="AR">AR — Argentina</option>
        <option value="KR">KR — Corea del Sud</option>
        <option value="TR">TR — Turchia</option>
        <option value="RU">RU — Russia</option>
        <option value="UA">UA — Ucraina</option>
      </SelectField>
    </div>
    <div class="field">
      <label>Tipo soggetto</label>
      <SelectField titolo="Tipo cliente" descrizione="Azienda o privato" v-model="modelValue.tipo">
        <option value="azienda">Azienda / soggetto passivo IVA</option>
        <option value="privato">Privato</option>
      </SelectField>
    </div>

    <!-- Avviso VIES e 7-septies sono sotto, dopo la sede -->
    </div>
   </div>
   </section>
   <section class="card" style="margin-bottom:0">
    <div class="card-head"><h2>Sede</h2></div>
    <div class="card-body">
    <div class="form-grid">
    <div class="field"><label>Indirizzo</label><input v-model="modelValue.indirizzo"></div>
    <div class="field"><label>CAP</label><input v-model="modelValue.cap" :placeholder="clienteEstero ? 'CAP locale (facoltativo)' : '5 cifre'"></div>
    <div class="field"><label>Comune / Città</label><input v-model="modelValue.comune"></div>
    <div class="field" v-if="!clienteEstero"><label>Provincia</label><input v-model="modelValue.provincia" maxlength="2" style="text-transform:uppercase"></div>

    </div>
   </div>
   </section>
   <section v-if="clienteEstero" class="card" style="margin-bottom:0">
    <div class="card-head"><h2>Regime IVA estero</h2></div>
    <div class="card-body">
    <div class="form-grid">
    <!-- Avviso VIES per aziende UE -->
    <div v-if="clienteEstero && modelValue.tipo === 'azienda' && ['AT','BE','BG','CY','CZ','DE','DK','EE','ES','FI','FR','GR','HR','HU','IE','LT','LU','LV','MT','NL','PL','PT','RO','SE','SI','SK'].includes((modelValue.paese ?? '').toUpperCase())" class="field full">
      <small class="note-legal" style="margin-top:4px">
        Azienda UE: la fattura userà <strong>N2.1 — inversione contabile</strong> (art. 7-ter DPR 633/72; dal 2027 art. 17 D.Lgs. 10/2026). Assicurarsi di essere iscritti al VIES (Impostazioni → Anagrafica fornitore) prima di emettere. Presentare l'elenco Intrastat servizi resi entro il 25 del mese dopo ogni trimestre.
      </small>
    </div>

    <!-- Servizi art. 7-septies (solo privati extra-UE) -->
    <div v-if="mostraServizi7Sep" class="field full">
      <div style="display:flex;align-items:center;gap:8px">
        <input id="servizi-7-septies" type="checkbox" v-model="modelValue.servizi7Septies" class="checkbox-app">
        <label for="servizi-7-septies" style="margin:0">Prestazioni rientranti nell'art. 7-septies DPR 633/72, dal 2027 art. 22 D.Lgs. 10/2026 (consulenza, elaborazione dati, pubblicità, cessione software, ecc.)</label>
      </div>
      <small class="note-legal" style="margin-top:4px;display:block">Se spuntato, la fattura a questo cliente privato extra-UE userà N2.1 + dicitura "non soggetta". Altrimenti trattamento ordinario forfettario (N2.2).</small>
      <div style="display:flex;justify-content:flex-end;margin-top:6px">
        <button type="button" class="btn-ai" :disabled="spiegaSeptiesInCorso" @click="aiutamiCapire7Septies">{{ spiegaSeptiesInCorso ? '…' : 'Spiega con AI' }}</button>
      </div>
    </div>

    </div>
   </div>
   </section>
   <section class="card" style="margin-bottom:0">
    <div class="card-head"><h2>Dati per il PDF del timesheet</h2></div>
    <div class="card-body">
    <div class="form-grid">
    <div class="field"><label>Figura</label><input v-model="modelValue.figura"></div>
    <div class="field"><label>Commessa</label><input v-model="modelValue.commessa"></div>
    <div class="field"><label>Cliente</label><input v-model="modelValue.clientePdf"></div>
    <div class="field"><label>Progetto</label><input v-model="modelValue.progetto"></div>
    </div>
   </div>
   </section>
  </div>

  <!-- Popup spiegazione AI (D.15 art. 7-septies) -->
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
/* btn-ai, btn-icon definiti in style.css globale */
</style>

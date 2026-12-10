<script setup>
import { maschera } from '../composables/mascheraIndirizzo.js';
import { chiediConferma } from '../composables/useConferma.js';
import SelectField from './common/SelectField.vue';
import ModuloPopup from './common/ModuloPopup.vue';
// Import BTC (FP-014): proposte da polling blockchain e da file,
// da confermare (con il controvalore EUR) o scartare. Stato del polling e import da file. Pagina Bitcoin.
import { ref, computed, onMounted } from 'vue';
import { api } from '../services/api.js';
import FileDrop from './common/FileDrop.vue';
import { registro } from '../registroEstensioni.js';
import { annoSelezionato } from '../composables/useAnnoSelezionato.js';

const emit = defineEmits(['cambiato']);

const SAT = 1e8;
const dati = ref(null);
const errore = ref('');
const info = ref('');
const occupato = ref(false);
const apertaId = ref(null); // proposta con il form di conferma aperto
const conf = ref({ euro: '', tipo: '' });
// Controllo dell'anno (solo dove un'estensione lo registra): prima di scrivere si mostra in quali anni cadono i movimenti
// quando non coincidono con l'anno aperto nel registro. Risolve con gli anni scelti o null (annullato).
const controllo = ref(null);
const controlloAnno = (riepilogo, etichettaConferma) => new Promise((risolvi) => { controllo.value = { riepilogo, etichettaConferma, risolvi }; });
const chiudiControllo = (anni) => { const r = controllo.value; controllo.value = null; r?.risolvi(anni); };
const annoMostrare = ref(null); // anno dei movimenti appena registrati, per il link «Mostra»

const eur = (n) => new Intl.NumberFormat('it-IT', { style: 'currency', currency: 'EUR' }).format(n ?? 0);
const dataIt = (iso) => iso.split('-').reverse().join('/');
const dataOra = (iso) => new Date(iso).toLocaleString('it-IT', { dateStyle: 'short', timeStyle: 'short' });
const btcTesto = (sat) => (sat / SAT).toFixed(8);
const numero = (v) => Number(String(v).replace(',', '.'));
const host = (url) => { try { return new URL(url).host; } catch { return url; } };

const inAttesa = computed(() => (dati.value?.proposte ?? []).filter((p) => p.stato === 'proposta'));
const scartate = computed(() => (dati.value?.proposte ?? []).filter((p) => p.stato === 'scartata'));
const imp = computed(() => dati.value?.impostazioni ?? {});
const attivo = computed(() => imp.value.abilitato && imp.value.avvisoPrivacyAccettato && imp.value.walletConfigurati);
const prossimo = computed(() => {
  const u = dati.value?.ultimoControllo;
  return attivo.value && u ? dataOra(new Date(Date.parse(u) + imp.value.intervalloMinuti * 60_000).toISOString()) : null;
});
// Perché il controllo manuale non è disponibile (mostrato al posto di nascondere il pulsante).
const motivoControllo = computed(() => {
  if (!imp.value.walletConfigurati) return 'Configura almeno un indirizzo wallet';
  if (!imp.value.avvisoPrivacyAccettato) return 'Accetta l\'avviso privacy';
  return '';
});

async function carica() {
  try {
    dati.value = await api.proposteImportBtc();
  } catch (err) {
    errore.value = err.message;
  }
}
onMounted(carica);

const CATEGORIE = { exchange: 'Exchange', 'mio-wallet': 'Mio wallet', persona: 'Persona' };
const SPIEGAZIONI = {
  exchange: 'Piattaforma di scambio (es. Kraken, Binance). Ingresso: di solito un acquisto. Uscita: di solito una vendita.',
  'mio-wallet': 'Un altro tuo wallet. Uscita: trasferimento tra wallet propri, senza costo né ricavo. Un ingresso da un tuo wallet resta solo etichettato.',
  persona: 'Un privato o un\'altra attività. Ingresso: pagamento ricevuto. Uscita: spesa.',
};

async function esegui(fn) {
  occupato.value = true;
  errore.value = '';
  info.value = '';
  try {
    await fn();
  } catch (err) {
    errore.value = err.message;
  } finally {
    occupato.value = false;
  }
}

const controlla = () => esegui(async () => {
  const r = await api.controllaImportBtc();
  info.value = r.nuove.length ? `${r.nuove.length} nuove transazioni da confermare.` : 'Nessuna nuova transazione.';
  if (r.discordanti.length) errore.value = `${r.discordanti.length} transazioni con dati discordanti tra i provider: non proposte.`;
  await carica();
});

const euroTesto = (n) => n.toFixed(2).replace('.', ',');
async function apriConferma(p) {
  apertaId.value = apertaId.value === p.id ? null : p.id;
  conf.value = { ricorda: '', etichetta: '', euro: p.valoreEur != null ? String(p.valoreEur).replace('.', ',') : '', euroAuto: '', cambio: null, nota: '', tipo: p.tipoSuggerito ?? p.tipoEuristico ?? (p.direzione === 'ingresso' ? 'ricevuto' : 'vendita') };
  if (apertaId.value !== p.id || p.valoreEur != null || !p.data) return;
  // Controvalore mancante: stima al cambio del minuto della transazione, o alla chiusura del giorno se manca l'orario (solo data e ora escono dal computer), sempre modificabile.
  const mia = conf.value;
  try {
    const { prezzoEurBtc, fonte } = await (p.ora ? api.prezzoMomentoBtc(p.ora) : api.prezzoGiornoBtc(p.data.slice(0, 10)));
    if (conf.value !== mia || mia.euro !== '') return;
    mia.euro = mia.euroAuto = euroTesto((p.satoshi / 1e8) * prezzoEurBtc);
    mia.cambio = { cambioEurBtc: prezzoEurBtc, fonteCambio: fonte };
    mia.nota = `Valore stimato: ${fonte}. Modificalo se hai il valore reale.`;
  } catch (err) {
    if (conf.value === mia) mia.nota = `Valore non recuperato automaticamente (${err.message}): inseriscilo a mano.`;
  }
}

const conferma = (p) => esegui(async () => {
  annoMostrare.value = null;
  const anno = Number(p.data?.slice(0, 4));
  if (registro.btcControlloAnno && anno && anno !== annoSelezionato.value) {
    const riepilogo = [{ anno, ingressi: p.direzione === 'ingresso' ? 1 : 0, uscite: p.direzione === 'uscita' ? 1 : 0, totale: 1 }];
    if (!(await controlloAnno(riepilogo, 'Registra'))) return;
  }
  const d = { tipo: conf.value.tipo };
  if (conf.value.tipo !== 'trasferimento') d[p.direzione === 'ingresso' ? 'costoEur' : 'ricavoEur'] = numero(conf.value.euro || 0);
  if (conf.value.cambio && conf.value.euro === conf.value.euroAuto) Object.assign(d, conf.value.cambio);
  if (conf.value.ricorda && p.controparte) await api.ricordaIndirizzoBtc({ indirizzo: p.controparte, etichetta: conf.value.etichetta, categoria: conf.value.ricorda });
  const r = await api.azioneProposta(p.id, 'conferma', d);
  info.value = (r.avvisi ?? []).join(' ') || 'Registrato.';
  if (registro.btcControlloAnno && anno && anno !== annoSelezionato.value) annoMostrare.value = anno;
  apertaId.value = null;
  await carica();
  emit('cambiato');
});

const azione = (p, nome) => esegui(async () => {
  await api.azioneProposta(p.id, nome);
  await carica();
});

// ── Import da file ──
const file = ref(null);
const formato = ref('auto');
const mappingDaConfermare = ref(null); // { intestazioni, mapping }

function sceltaFile(files) {
  file.value = files[0] ?? null;
  mappingDaConfermare.value = null;
}

const importaFile = (opzioni = {}) => esegui(async () => {
  if (!file.value) return;
  annoMostrare.value = null;
  const chiama = (extra = {}) => api.importaFileBtc(file.value, { formato: formato.value, ...opzioni, ...extra }).catch(async (err) => {
    // Formato sconosciuto: l'analisi AI invia dati fiscali (hash per indirizzi/txid) solo con consenso esplicito.
    if (err.codice === 'AUTORIZZAZIONE_RICHIESTA' && await chiediConferma('Formato non riconosciuto: l\'AI analizzerà alcune righe per proporre le colonne. Indirizzi e TXID sono sostituiti da hash, ma date e importi vengono inviati al provider AI. Procedere?', { titolo: 'Inviare i dati all\'AI?', ok: 'Procedi' })) {
      return api.importaFileBtc(file.value, { formato: formato.value, ...opzioni, ...extra, conferma: true });
    }
    throw err;
  });
  let r = await chiama(registro.btcControlloAnno ? { anteprima: true } : {});
  if (r.anteprima) {
    // Nessuna proposta è ancora scritta: se i movimenti cadono in anni diversi da quello aperto si sceglie prima.
    let anni;
    if (r.perAnno.some((x) => x.anno !== annoSelezionato.value)) {
      anni = await controlloAnno(r.perAnno, `Importa ${r.nuove} ${r.nuove === 1 ? 'movimento' : 'movimenti'}`);
      if (!anni) return;
    }
    r = await chiama(anni ? { anni } : {});
  }
  if (r.richiedeMapping) {
    mappingDaConfermare.value = { intestazioni: r.intestazioni, mapping: { ...r.mappingProposto } };
    return;
  }
  mappingDaConfermare.value = null;
  file.value = null;
  info.value = `Importato: ${r.nuove} nuove proposte, ${r.duplicate} già note${r.fuoriAnni ? `, ${r.fuoriAnni} di altri anni non importate` : ''}${r.scartate ? `, ${r.scartate} righe non valide` : ''}${r.ignorate ? `, ${r.ignorate} depositi/prelievi ignorati` : ''}.`;
  await carica();
});

const confermaMapping = () => importaFile({ mapping: mappingDaConfermare.value.mapping });
</script>

<template>
  <div class="import-btc">
    <div class="stato-polling">
      <span class="badge-mono">{{ attivo ? 'Controllo automatico attivo' : 'Controllo automatico non attivo' }}</span>
      <span v-if="dati?.ultimoControllo" class="nota">Ultimo controllo {{ dataOra(dati.ultimoControllo) }}</span>
      <span v-if="prossimo" class="nota">Prossimo {{ prossimo }}</span>
      <router-link v-if="!attivo" to="/impostazioni?da=1" class="nota">Attivalo in Impostazioni → Fornitore → Wallet Bitcoin</router-link>
    </div>
    <p v-if="dati?.ultimoErrore" class="avviso-riga avviso-warn" role="alert">Ultimo controllo fallito: {{ dati.ultimoErrore }}</p>
    <p v-if="errore" class="avviso-riga avviso-warn" role="alert">{{ errore }}</p>
    <p v-if="info" class="avviso-riga avviso-info" :class="{ 'avviso-azione': annoMostrare }" role="status"><span>{{ info }}</span>
      <button v-if="annoMostrare" type="button" class="btn btn-blue" @click="annoSelezionato = annoMostrare; annoMostrare = null">Mostra il {{ annoMostrare }}</button>
    </p>
    <component :is="registro.btcControlloAnno" v-if="controllo && registro.btcControlloAnno" :riepilogo="controllo.riepilogo" :anno-aperto="annoSelezionato" :etichetta-conferma="controllo.etichettaConferma" @conferma="chiudiControllo" @annulla="chiudiControllo(null)" />

    <component :is="registro.btcImportAzioni" v-if="registro.btcImportAzioni" @cambiato="carica().then(() => emit('cambiato'))" />

    <div class="azioni">
      <button type="button" class="btn btn-blue" :disabled="occupato || !!motivoControllo" :title="motivoControllo" @click="controlla">Controlla ora</button>
      <div class="field campo-provider">
        <label for="import-formato">Provider / exchange</label>
        <SelectField titolo="Formato file" descrizione="Come interpretare il file importato" id="import-formato" v-model="formato" :disabled="occupato">
          <option value="auto">Riconoscimento automatico</option>
          <optgroup label="Wallet">
            <option value="sparrow">Sparrow (CSV)</option>
            <option value="electrum">Electrum (CSV)</option>
            <option value="json">JSON (Electrum)</option>
          </optgroup>
          <optgroup label="Exchange">
            <option value="kraken">Kraken (ledger CSV)</option>
            <option value="binance">Binance (report fiscale CSV)</option>
            <option value="coinbase">Coinbase (CSV)</option>
            <option value="onetrading">One Trading (CSV)</option>
          </optgroup>
        </SelectField>
      </div>
      <FileDrop class="drop-import" accept=".csv,.json,text/csv,application/json" :disabled="occupato"
        :label="file ? file.name : 'Trascina qui il file o clicca per sfogliare'" :label-touch="file ? file.name : 'Tocca per scegliere il file'" @change="sceltaFile" />
      <button type="button" class="btn btn-primary" :disabled="occupato || !file" @click="importaFile()">Importa</button>
    </div>
    <p v-if="motivoControllo" class="note-legal">«Controlla ora» non disponibile: {{ motivoControllo.toLowerCase() }}. L'import da file funziona comunque.</p>

    <ModuloPopup v-if="mappingDaConfermare" titolo="Colonne del file" descrizione="Formato non riconosciuto: l'AI propone queste colonne. Verifica e conferma." @chiudi="mappingDaConfermare = null">
      <div class="form-grid">
        <div v-for="[chiave, etichetta, obbligatoria] in [['colonnaData', 'Data', true], ['colonnaImporto', 'Importo BTC', true], ['colonnaTxid', 'TXID', false], ['colonnaEur', 'Controvalore EUR', false], ['colonnaTipo', 'Tipo (entrata/uscita)', false]]" :key="chiave" class="field">
          <label :for="`map-${chiave}`">{{ etichetta }}</label>
          <SelectField :titolo="`Colonna: ${etichetta}`" descrizione="Colonna del file corrispondente a questo campo" :id="`map-${chiave}`" v-model="mappingDaConfermare.mapping[chiave]">
            <option v-if="!obbligatoria" :value="null">— nessuna —</option>
            <option v-for="(h, i) in mappingDaConfermare.intestazioni" :key="i" :value="i">{{ h }}</option>
          </SelectField>
        </div>
        <div class="field">
          <label for="map-unita">Unità importo</label>
          <SelectField titolo="Unità importo" descrizione="Unità in cui è espresso l'importo" id="map-unita" v-model="mappingDaConfermare.mapping.unita"><option value="btc">BTC</option><option value="satoshi">Satoshi</option></SelectField>
        </div>
      </div>
      <template #azioni>
        <button type="button" class="btn btn-ok" :disabled="occupato" @click="confermaMapping">Importa</button>
        <button type="button" class="btn btn-warn" @click="mappingDaConfermare = null">Annulla</button>
      </template>
    </ModuloPopup>

    <p v-if="!dati" class="note-legal">Caricamento…</p>
    <p v-else-if="!inAttesa.length" class="note-legal">Nessuna transazione da confermare.</p>
    <ul v-else class="proposte">
      <li v-for="p in inAttesa" :key="p.id">
        <div class="riga">
          <div class="dettaglio">
            <strong>{{ p.direzione === 'ingresso' ? '+' : '−' }}{{ btcTesto(p.satoshi) }} BTC</strong>
            <span class="nota">{{ p.data ? dataIt(p.data) : 'in attesa di conferme' }} · {{ p.direzione === 'ingresso' ? 'ricevuto' : 'inviato' }}</span>
            <span class="nota">
              {{ p.fonte === 'import-file' ? 'da file' : `blockchain (${(p.providers ?? []).map(host).join(', ')}) · ${p.conferme} conferme` }}
              <template v-if="p.valoreEur != null"> · {{ eur(p.valoreEur) }}</template>
            </span>
            <a v-if="p.fonte !== 'import-file' && p.txid" class="nota" :href="`https://www.blockchain.com/it/explorer/transactions/btc/${p.txid}`" target="_blank" rel="noopener noreferrer">Dettagli transazione ↗</a>
            <span v-if="p.controparte" class="nota">{{ p.direzione === 'ingresso' ? 'Da' : 'A' }}: {{ maschera(p.controparte) }}<template v-if="p.controparteNota"> · {{ p.controparteNota.etichetta || CATEGORIE[p.controparteNota.categoria] }}</template></span>
          </div>
          <div class="azioni-riga">
            <button type="button" class="btn btn-ok" :disabled="occupato || !p.data" :title="p.data ? '' : 'Transazione non ancora confermata'" @click="apriConferma(p)">Conferma…</button>
            <button type="button" class="btn btn-warn" :disabled="occupato" @click="azione(p, 'scarta')">Scarta</button>
          </div>
        </div>
        <p v-for="a in p.avvisi" :key="a" class="avviso-riga avviso-warn">{{ a }}</p>
        <ModuloPopup v-if="apertaId === p.id" come-form :titolo="p.direzione === 'ingresso' ? 'Conferma ingresso' : 'Conferma uscita'" :descrizione="`${p.direzione === 'ingresso' ? '+' : '−'}${btcTesto(p.satoshi)} BTC · ${p.data ? dataIt(p.data) : ''}`" @invia="conferma(p)" @chiudi="apertaId = null">
          <div class="form-grid colonna">
            <div v-if="p.controparte" class="scheda-controparte">
              <span class="scheda-etichetta">{{ p.direzione === 'ingresso' ? 'Ricevuto da' : 'Inviato a' }}</span>
              <span class="scheda-valore"><code :title="p.controparte">{{ maschera(p.controparte) }}</code><template v-if="p.controparteNota"> · {{ p.controparteNota.etichetta || CATEGORIE[p.controparteNota.categoria] }}</template></span>
            </div>
            <div class="field">
              <label :for="`c-tipo-${p.id}`">Tipo</label>
              <SelectField titolo="Tipo operazione" descrizione="Natura dell'operazione da registrare" :id="`c-tipo-${p.id}`" v-model="conf.tipo">
                <template v-if="p.direzione === 'ingresso'"><option value="ricevuto">Ricevuto</option><option value="acquisto">Acquisto</option><option value="mining">Mining</option></template>
                <template v-else><option value="vendita">Vendita</option><option value="spesa">Spesa</option><option value="trasferimento">Trasferimento tra wallet propri</option></template>
              </SelectField>
            </div>
            <div v-if="p.controparte && !p.controparteNota" class="field">
              <label :for="`c-ric-${p.id}`">Ricorda indirizzo come</label>
              <SelectField titolo="Ricorda indirizzo" descrizione="Le prossime transazioni con questo indirizzo useranno il tipo suggerito" :id="`c-ric-${p.id}`" v-model="conf.ricorda">
                <option value="" data-descrizione="L'indirizzo non viene salvato">Non ricordare</option><option v-for="(t, k) in CATEGORIE" :key="k" :value="k" :data-descrizione="SPIEGAZIONI[k]">{{ t }}</option>
              </SelectField>
            </div>
            <div v-if="conf.ricorda" class="field">
              <label :for="`c-etic-${p.id}`">Etichetta (facoltativa)</label>
              <input :id="`c-etic-${p.id}`" v-model="conf.etichetta" type="text" placeholder="es. Kraken">
            </div>
            <div v-if="conf.tipo !== 'trasferimento'" class="field">
              <label :for="`c-eur-${p.id}`">{{ p.direzione === 'ingresso' ? 'Costo (EUR)' : 'Ricavo (EUR)' }}</label>
              <input :id="`c-eur-${p.id}`" v-model="conf.euro" type="text" inputmode="decimal" placeholder="0,00" required>
              <small v-if="conf.nota" class="nota">{{ conf.nota }}</small>
            </div>
          </div>
          <template #azioni>
            <button type="submit" class="btn btn-ok" :disabled="occupato">Registra</button>
            <button type="button" class="btn btn-warn" @click="apertaId = null">Annulla</button>
          </template>
        </ModuloPopup>
      </li>
    </ul>

    <details v-if="scartate.length" class="scartate">
      <summary>Scartate ({{ scartate.length }})</summary>
      <ul class="proposte">
        <li v-for="p in scartate" :key="p.id" class="riga">
          <span class="dettaglio"><strong>{{ p.direzione === 'ingresso' ? '+' : '−' }}{{ btcTesto(p.satoshi) }} BTC</strong> <span class="nota">{{ p.data ? dataIt(p.data) : '' }}</span></span>
          <button type="button" class="btn btn-blue" :disabled="occupato" @click="azione(p, 'ripristina')">Ripristina</button>
        </li>
      </ul>
    </details>
  </div>
</template>

<style scoped>
.stato-polling { display: flex; gap: 12px; flex-wrap: wrap; align-items: center; }
.avviso-riga { margin-top: 8px; font-size: var(--font-size-xs); padding: 6px 10px; border-radius: var(--radius-sm); }
.avviso-warn { background: var(--warn-bg); color: var(--warn); font-weight: 600; }
.avviso-info { background: var(--ground); border: 1px solid var(--line); color: var(--ink-soft); }
.colonna { grid-template-columns: 1fr; gap: 14px; }
.scheda-controparte { display: flex; justify-content: space-between; align-items: baseline; gap: 12px; background: var(--ground); border: 1px solid var(--line); border-radius: var(--radius-md); padding: 10px 12px; }
.scheda-etichetta { color: var(--muted); font-size: var(--font-size-xs); }
.scheda-valore { font-weight: 600; text-align: right; overflow-wrap: anywhere; }
.azioni { display: flex; gap: var(--gap-sm); flex-wrap: wrap; align-items: flex-end; margin: 14px 0; }
.campo-provider { min-width: 220px; }
.azioni .drop-import { flex: 1; min-width: 220px; padding: 9px 16px; }
.proposte { list-style: none; margin: 0; padding: 0; display: flex; flex-direction: column; gap: var(--gap-sm); }
.proposte > li { border: 1px solid var(--line); border-radius: var(--radius-md); padding: 10px 12px; }
.riga { display: flex; justify-content: space-between; gap: 12px; align-items: center; flex-wrap: wrap; }
.dettaglio { display: flex; flex-direction: column; gap: 2px; }
.azioni-riga { display: flex; gap: var(--gap-sm); }
.nota { font-size: var(--font-size-xs); color: var(--muted); }
.scartate { margin-top: 14px; }
.scartate summary { cursor: pointer; font-size: var(--font-size-sm); color: var(--ink-soft); margin-bottom: 8px; }
@media (max-width: 640px) { .form-grid { grid-template-columns: 1fr; } }
</style>

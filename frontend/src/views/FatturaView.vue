<script setup>
import { annoSelezionato } from '../composables/useAnnoSelezionato.js';
import { meseSelezionato } from '../composables/useMeseSelezionato.js';
import { descriviStatoSdi, tappaPerStato, ricevutaAttuale, TIPI_ACCETTAZIONE_SDI } from '../composables/useStatoSdi.js';
import TabbarPassi from '../components/common/TabbarPassi.vue';
import ListaPopup from '../components/common/ListaPopup.vue';
import { chiediConferma, avvisa } from '../composables/useConferma.js';
import AiutoTermine from '../components/common/AiutoTermine.vue';
import SelectField from '../components/common/SelectField.vue';
import DateField from '../components/common/DateField.vue';
import ModuloPopup from '../components/common/ModuloPopup.vue';
import CompletaDatiPopup from '../components/CompletaDatiPopup.vue';
// Schermata Fatture: calcolo automatico da timesheet, generazione XML FatturaPA,
// invio PEC. Il calcolo compenso è ricavato dal backend (unica fonte di verità sui totali).
import { ref, computed, watch, onMounted } from 'vue';
import { useRoute, useRouter } from 'vue-router';
import { clienteAttivoId } from '../composables/useClienteAttivo.js';
import MonthSwitcher from '../components/common/MonthSwitcher.vue';
import StatoPagina from '../components/common/StatoPagina.vue';
import ClienteSwitcher from '../components/common/ClienteSwitcher.vue';
import TemplateStampa from '../components/common/TemplateStampa.vue';
import { api, richiesta } from '../services/api.js';
import { capacita } from '../composables/useCapacita.js';
import { registro } from '../registroEstensioni.js';
import { caricaQuota, daAccantonare } from '../composables/useAccantonamento.js';
import { esportaPdf, generaPdfBlob } from '../composables/usePdfExport.js';
import { inviaPdfEmail } from '../composables/useMailto.js';
import { preparaDatiFattura, pagamentoDaConfig } from '../composables/useTemplateData.js';
import { formattaEuro, esitoInvioEmail, dataIt } from '../composables/useFormati.js';
import { daRimborsareNota as calcolaDaRimborsareNota, anteprimaManuale, indirizzoBech32NonValido } from '../composables/useCalcoliFattura.js';

// Una vista di dettaglio (shell compatta) arriva con mese e cliente nel percorso; senza, vale il mese corrente.
const route = useRoute();
const router = useRouter();
const query = route.query;
// Dal percorso entrano solo valori sensati: mese e anno finiscono nei selettori condivisi con le altre viste.
const interoIn = (v, min, max) => (Number.isInteger(Number(v)) && Number(v) >= min && Number(v) <= max ? Number(v) : null);
if (interoIn(query.anno, 1900, 2200)) annoSelezionato.value = Number(query.anno);
const anno = annoSelezionato;
if (interoIn(query.mese, 1, 12)) meseSelezionato.value = Number(query.mese);
const mese = meseSelezionato;
const config = ref(null);
const valuteLista = ref([]);
const clienteId = ref(null);
const anteprima = ref(null);
const fatturaGenerata = ref(null);
const anteprimaRef = ref(null);
const inviandoPec = ref(false);
const esitoPec = ref('');
const importoNota = ref('');
// Il GET fattura non arricchisce lo stato pagamento: quanto già incassato oltre il dovuto dopo la nota.
const daRimborsareNota = computed(() => calcolaDaRimborsareNota(fatturaGenerata.value));
const lavorandoNota = ref(false);
const esitoNota = ref('');
const meseMinimo = ref(null);
const controllandoSdi = ref(false);
const esitoSdi = ref('');
const ricevuteSdi = ref([]);
const inviandoEmail = ref(false);
const esitoEmail = ref('');

// Fattura manuale: importo e dicitura liberi, nessun calcolo da timesheet.
const modoManuale = ref(false);
const importoManuale = ref(0);
const descrizioneManuale = ref('');
const previsioneManuale = ref(null);
let _previsioneDebounce = null;
const dataFattura = ref('');
const dataScadenzaPagamento = ref('');
const rate = ref(null); // rate di pagamento (estensione): null = pagamento unico
const rateToccate = ref(false); // solo se scelte qui vanno nel corpo di «Genera»; altrimenti il backend tiene quelle congelate finché tornano
const salvandoScadenza = ref(false);

const importoValido = computed(() => Number.isFinite(Number(importoManuale.value)) && Number(importoManuale.value) > 0);

function dataDefault() {
  return `${anno.value}-${String(mese.value).padStart(2, '0')}-28`;
}

const clientiAttivi = computed(() => config.value?.clienti.filter(c => c.attivo) ?? []);
// In Fatture restano apribili anche i disattivati che hanno documenti: per incassi, scarti e note di credito.
const documenti = ref([]); // null: elenco non leggibile, i disattivati restano tutti visibili
const clientiVisibili = computed(() => [
  ...clientiAttivi.value,
  ...(config.value?.clienti.filter(c => !c.attivo && (documenti.value?.some(d => d.clienteId === c.id) ?? true)) ?? []),
]);
const vociClienti = computed(() => clientiVisibili.value.map(c => (c.attivo ? c : { ...c, denominazione: `${c.denominazione || 'Cliente senza nome'} (disattivato)` })));
const clienteCorrente = computed(() => clientiVisibili.value.find(c => c.id === clienteId.value) ?? null);
// Nessuna fattura nuova a un cliente disattivato: si lavora solo su quelle esistenti.
const nuovaBloccata = computed(() => clienteCorrente.value != null && !clienteCorrente.value.attivo && !fatturaGenerata.value);
const soloFatture = computed(() => clienteCorrente.value?.gestione === 'fatture');
// Cliente "solo fatture": nessun calcolo da timesheet, importo sempre libero.
watch(soloFatture, (v) => { if (v) modoManuale.value = true; }, { immediate: true });

// Fatture storiche importate da XML possono avere una descrizione salvata senza il
// totale ore (fedele al documento originale emesso): a video, solo per leggibilità,
// si integra il dato ore preso da oreTotali se non già menzionato nel testo.
const descrizioneVisualizzata = computed(() => {
  if (modoManuale.value) return descrizioneManuale.value;
  const descrizioneSalvata = fatturaGenerata.value?.descrizione;
  // Fattura salvata senza ore (importata a più righe): non si prendono quelle del timesheet di oggi.
  const oreTotali = fatturaGenerata.value ? fatturaGenerata.value.oreTotali : anteprima.value?.totaleOre;
  if (descrizioneSalvata) {
    if (/ore/i.test(descrizioneSalvata) || oreTotali == null) return descrizioneSalvata;
    return `${descrizioneSalvata} per un totale di ${oreTotali.toFixed(2)} ore mensili.`;
  }
  return `Servizi di Informatica prestati per vs. Azienda conto terzi per un totale di ${(anteprima.value?.totaleOre ?? 0).toFixed(2)} ore mensili.`;
});

const anteprimaEffettiva = computed(() => {
  // Fattura già salvata (generata o importata da XML): mostra i valori congelati,
  // non ricalcolare dal timesheet corrente — che per un mese storico può essere vuoto.
  if (fatturaGenerata.value) return fatturaGenerata.value;
  if (!modoManuale.value) return anteprima.value;
  if (!config.value) return null;
  return anteprimaManuale(importoManuale.value, {
    ...config.value.fatturazione,
    rivalsaCliente: clienteCorrente.value?.rivalsaInps,
    rivalsaConfig: config.value.forfettario?.rivalsaInps,
  });
});

const templateIdFattura = computed(() => clienteCorrente.value?.templateFatturaId || 'fattura-default');
const datiFattura = computed(() => {
  if (!config.value || !clienteCorrente.value || !anteprimaEffettiva.value) return null;
  return preparaDatiFattura({
    fornitore: config.value.fornitore,
    cliente: clienteCorrente.value,
    numero: fatturaGenerata.value?.numero ?? '—',
    data: fatturaGenerata.value?.data ?? dataFattura.value,
    descrizione: descrizioneVisualizzata.value,
    imponibile: anteprimaEffettiva.value.imponibile,
    bollo: anteprimaEffettiva.value.bollo,
    rivalsaInps: anteprimaEffettiva.value.rivalsaInps ?? 0,
    bolloApplicabile: anteprimaEffettiva.value.bolloApplicabile,
    nettoAPagare: anteprimaEffettiva.value.nettoAPagare,
    trattamentoEstero: fatturaGenerata.value ? fatturaGenerata.value.trattamentoEstero : anteprima.value?.trattamentoEstero,
    // Se già generata, usa i valori congelati in fattura (immutabili dopo l'emissione):
    // altrimenti mostra un'anteprima dal cliente corrente.
    pagamentoBtc: fatturaGenerata.value?.pagamentoBtc ?? clienteCorrente.value.pagamentoBtc,
    causaleBtc: fatturaGenerata.value?.causaleBtc ?? clienteCorrente.value.causaleBtc,
    pagamento: fatturaGenerata.value ? (fatturaGenerata.value.pagamento ?? null) : pagamentoDaConfig(config.value, clienteCorrente.value),
    dataScadenzaPagamento: fatturaGenerata.value?.dataScadenzaPagamento ?? null,
    rate: rate.value,
  });
});

// Le diciture estere dipendono dalla data del documento: cambiandola l'anteprima si richiede di nuovo.
watch(dataFattura, async (data) => {
  const prima = anteprima.value;
  if (fatturaGenerata.value || !prima || !data || prima.data === data) return;
  const nuova = await richiesta(`/invoice/${prima.anno}/${prima.mese}/${prima.clienteId}/anteprima?data=${data}`).catch(() => null);
  // Risposta superata se nel frattempo sono cambiati cliente, mese o data.
  const stessoDocumento = anteprima.value === prima && clienteId.value === prima.clienteId && anno.value === prima.anno && mese.value === prima.mese;
  if (nuova && stessoDocumento && dataFattura.value === data) anteprima.value = { ...nuova, clienteId: prima.clienteId };
});

// Copia in arrivo da «Duplica» (estensione): si applica quando la destinazione è caricata e ancora senza fattura.
let copiaInArrivo = null;
function duplicaIn({ anno: a, mese: m, clienteId: c, importo, descrizione }) {
  copiaInArrivo = { importo, descrizione };
  anno.value = a;
  mese.value = m;
  clienteId.value = c;
}

let ultimaRichiesta = 0;
const erroreCaricamento = ref('');
async function caricaAnteprima({ azzera = false } = {}) {
  if (!clienteId.value) return;
  const mia = ++ultimaRichiesta; // con cambi rapidi di mese o cliente conta solo l'ultima risposta
  // Il documento del mese precedente non resta in pagina mentre carica quello nuovo: il riepilogo di invio e i pulsanti
  // si riferiscono sempre ai valori attuali di anno, mese e cliente.
  // (Solo al cambio di mese o cliente: dopo un'azione sullo stesso documento il ricaricamento non lo svuota.)
  if (azzera) { fatturaGenerata.value = null; ricevuteSdi.value = []; anteprima.value = null; }
  erroreCaricamento.value = '';
  let anteprimaNuova; let fatturaNuova;
  const cliente = clienteId.value;
  try {
    [anteprimaNuova, fatturaNuova] = await Promise.all([
      api.anteprimaFattura(anno.value, mese.value, clienteId.value),
      api.getFattura(anno.value, mese.value, clienteId.value),
    ]);
  } catch (err) {
    if (mia === ultimaRichiesta) { anteprima.value = null; fatturaGenerata.value = null; ricevuteSdi.value = []; erroreCaricamento.value = err?.message || 'Caricamento non riuscito.'; }
    return;
  }
  if (mia !== ultimaRichiesta) return;
  anteprima.value = { ...anteprimaNuova, clienteId: cliente };
  fatturaGenerata.value = fatturaNuova;
  dataFattura.value = fatturaGenerata.value?.data ?? dataDefault();
  rate.value = fatturaGenerata.value?.rate ?? null;
  rateToccate.value = false;
  // Valuta congelata nella fattura: senza ricaricarla, «Rigenera» perde la causale con il cambio.
  const v = fatturaGenerata.value?.valutaFattura;
  valutaFatturaCodice.value = v?.codice ?? '';
  valutaFatturaCambio.value = v?.cambio ?? null;
  valutaFatturaFonte.value = v?.fonte ?? '';
  valutaFatturaDataQuotazione.value = v?.dataQuotazione ?? '';
  dataCambioFattura = fatturaGenerata.value?.data ?? '';
  if (copiaInArrivo && !fatturaGenerata.value) {
    modoManuale.value = true;
    importoManuale.value = copiaInArrivo.importo;
    descrizioneManuale.value = copiaInArrivo.descrizione;
  }
  copiaInArrivo = null;
  dataScadenzaPagamento.value = fatturaGenerata.value?.dataScadenzaPagamento ?? '';
  await caricaRicevuteSdi();
  if (mia !== ultimaRichiesta) return;
  // La tappa scelta dall'utente mentre la pagina carica non si sovrascrive.
  if (tappaDaAssegnare.value) { tappa.value = tappaPerStato(fatturaGenerata.value, ricevuteSdi.value); tappaDaAssegnare.value = false; }
}

async function caricaRicevuteSdi() {
  const mia = ultimaRichiesta; // una risposta arrivata dopo un cambio di mese o cliente non va mescolata alla fattura nuova
  const ricevute = fatturaGenerata.value ? await api.ricevuteSdiFattura(anno.value, mese.value, clienteId.value) : [];
  if (mia === ultimaRichiesta) ricevuteSdi.value = ricevute;
}

async function aggiornaMeseMinimo() {
  const [mesiTimesheet, mesiFatture] = await Promise.all([api.listMesiTimesheet(), api.listMesiFatturati()]);
  const chiavi = [...mesiTimesheet, ...mesiFatture]
    .filter(m => m.clienteId === clienteId.value)
    .map(m => m.chiave.slice(0, 7));
  meseMinimo.value = chiavi.length ? chiavi.sort()[0] : null;
}

// Valuta fattura: codice ISO (es. USD) e cambio Banca d'Italia da congelare alla generazione.
const valutaFatturaCodice = ref('');
const valutaFatturaCambio = ref(null);
const valutaFatturaFonte = ref('');
const valutaFatturaDataQuotazione = ref('');
const caricandoCambioFattura = ref(false);
const erroreCambioFattura = ref('');
let dataCambioFattura = ''; // data della fattura per cui il cambio è stato preso o congelato

// Cambiando la data della fattura il cambio si riprende per il nuovo giorno (sostituisce anche un valore modificato a mano).
watch(dataFattura, (nuova) => {
  if (valutaFatturaCodice.value && valutaFatturaCambio.value && nuova && nuova !== dataCambioFattura) recuperaCambioFattura();
});

async function recuperaCambioFattura() {
  const codice = valutaFatturaCodice.value.toUpperCase();
  if (!codice || codice === 'EUR') return;
  const data = dataFattura.value || new Date().toISOString().slice(0, 10);
  dataCambioFattura = data;
  caricandoCambioFattura.value = true;
  erroreCambioFattura.value = '';
  try {
    const risultato = await api.cambioValuta(data, codice);
    valutaFatturaCambio.value = risultato.cambio;
    valutaFatturaFonte.value = risultato.fonte;
    valutaFatturaDataQuotazione.value = risultato.data;
  } catch (err) {
    erroreCambioFattura.value = err.message;
  } finally {
    caricandoCambioFattura.value = false;
  }
}

async function generaFattura(confermaSoglia = false) {
  const dati = modoManuale.value
    ? { importo: Number(importoManuale.value), descrizione: descrizioneManuale.value, data: dataFattura.value }
    : { data: dataFattura.value };
  if (confermaSoglia) dati.confermaSoglia = true;
  if (rateToccate.value) dati.rate = rate.value ?? [];
  const codice = valutaFatturaCodice.value.toUpperCase();
  if (codice && codice !== 'EUR' && valutaFatturaCambio.value > 0) {
    dati.valutaCodice = codice;
    dati.valutaCambio = valutaFatturaCambio.value;
    dati.valutaFonte = valutaFatturaFonte.value;
    dati.valutaDataQuotazione = valutaFatturaDataQuotazione.value;
  }
  try {
    fatturaGenerata.value = await api.generaFattura(anno.value, mese.value, clienteId.value, dati);
    rate.value = fatturaGenerata.value?.rate ?? null;
    rateToccate.value = false;
    caricaSequenza();
    dataFattura.value = fatturaGenerata.value?.data ?? dataFattura.value;
    await caricaRicevuteSdi();
  } catch (err) {
    if (err.tipo === 'soglia100' || err.tipo === 'soglia85') {
      if (await chiediConferma(err.message, { titolo: 'Soglia forfettario', ok: 'Genera comunque' })) await generaFattura(true);
    } else {
      throw err;
    }
  }
}

async function salvaScadenzaPagamento() {
  salvandoScadenza.value = true;
  try {
    fatturaGenerata.value = await api.impostaScadenzaPagamento(anno.value, mese.value, clienteId.value, dataScadenzaPagamento.value || null);
  } finally {
    salvandoScadenza.value = false;
  }
}

function formattaData(valore) {
  return new Date(valore).toLocaleDateString('it-IT');
}

async function eliminaPagamento(indice) {
  if (!(await chiediConferma('Eliminare il pagamento registrato? Lo stato di incasso della fattura verrà ricalcolato.', { titolo: 'Elimina pagamento', ok: 'Elimina' }))) return;
  await api.eliminaPagamentoFattura(fatturaGenerata.value.anno, fatturaGenerata.value.mese, fatturaGenerata.value.clienteId, indice);
  fatturaGenerata.value = await api.getFattura(anno.value, mese.value, clienteId.value);
}

// Stessi codici della modalità di pagamento di fornitore e clienti.
const METODI_INCASSO = [['MP05', 'Bonifico'], ['MP19', 'Addebito diretto SEPA'], ['MP08', 'Carta di pagamento'], ['MP02', 'Assegno'], ['MP01', 'Contanti'], ['BTC', 'Bitcoin']];

async function salvaMetodo(indice, metodo) {
  const { anno: a, mese: m, clienteId: c } = fatturaGenerata.value;
  try {
    fatturaGenerata.value = await richiesta(`/invoice/${a}/${m}/${c}/pagamenti/${indice}`, { method: 'PATCH', body: JSON.stringify({ metodo }) });
  } catch (err) {
    await avvisa(err.message);
  }
}

// Incasso in valuta estera (es. USD, GBP): importo EUR calcolato dal backend (importoValuta / cambio).
const mostraFormValuta = ref(false);
const valutaForm = ref({ codice: 'USD', importoValuta: null, cambio: null, fonte: '', dataQuotazione: '' });
const registrandoValuta = ref(false);
const erroreValuta = ref('');
const caricandoCambioValuta = ref(false);

function apriFormValuta() {
  if (motivoBtcDisabilitato.value) { avvisoModale.value = motivoBtcDisabilitato.value; return; }
  mostraFormValuta.value = true;
  valutaForm.value = { codice: 'USD', importoValuta: null, cambio: null, fonte: '', dataQuotazione: '' };
  erroreValuta.value = '';
}

async function recuperaCambioIncasso() {
  const codice = valutaForm.value.codice?.toUpperCase();
  if (!codice) return;
  const data = fatturaGenerata.value?.data || new Date().toISOString().slice(0, 10);
  caricandoCambioValuta.value = true;
  erroreValuta.value = '';
  try {
    const risultato = await api.cambioValuta(data, codice);
    valutaForm.value.cambio = risultato.cambio;
    valutaForm.value.fonte = risultato.fonte;
    valutaForm.value.dataQuotazione = risultato.data;
  } catch (err) {
    erroreValuta.value = err.message;
  } finally {
    caricandoCambioValuta.value = false;
  }
}

async function registraPagamentoValuta() {
  registrandoValuta.value = true;
  erroreValuta.value = '';
  try {
    const risultato = await api.confermaPagamentoValutaFattura(
      fatturaGenerata.value.anno, fatturaGenerata.value.mese, fatturaGenerata.value.clienteId,
      new Date().toISOString().slice(0, 10), {
        codiceValuta: valutaForm.value.codice?.toUpperCase(),
        importoValuta: valutaForm.value.importoValuta,
        cambio: valutaForm.value.cambio,
        fonte: valutaForm.value.fonte,
        dataQuotazione: valutaForm.value.dataQuotazione,
      },
    );
    fatturaGenerata.value = risultato.fattura;
    mostraFormValuta.value = false;
  } catch (err) {
    erroreValuta.value = err.message;
  } finally {
    registrandoValuta.value = false;
  }
}

// Incasso in BTC: l'EUR è calcolato dal
// backend, mai inviato dal client — qui solo i dati grezzi della transazione/cambio.
const mostraFormBtc = ref(false);
const avvisoModale = ref('');
const motivoBtcDisabilitato = computed(() => {
  if (!fatturaGenerata.value) return 'Genera prima la fattura per poter registrare un incasso.';
  if (fatturaGenerata.value.residuo <= 0) return 'Fattura già saldata: nessun residuo da incassare.';
  return '';
});
const btcForm = ref({ txid: '', satoshi: null, cambioEurBtc: null, fonteCambio: '', dataOraCambio: '', indirizzoDestinatario: '' });
const registrandoBtc = ref(false);
const erroreBtc = ref('');
const erroreBtcSuIndirizzo = ref(false); // true: mostra erroreBtc sotto Indirizzo; false: sotto TXID
const indirizzoLibero = ref(false); // true: mostra input libero invece della select dei wallet configurati
const caricandoTx = ref(false);
const caricandoCambio = ref(false);

function apriFormBtc() {
  if (motivoBtcDisabilitato.value) { avvisoModale.value = motivoBtcDisabilitato.value; return; }
  mostraFormBtc.value = true;
  resetFormBtc();
}

// Ultimo indirizzo di destinazione scelto, persistito come default per la fattura
// successiva (stesso pattern di clienteAttivoId in localStorage).
function indirizzoBtcDefault() {
  const ultimo = localStorage.getItem('indirizzoBtcUltimo');
  if (ultimo && config.value?.walletBtc?.some((w) => w.indirizzo === ultimo)) return ultimo;
  return config.value?.walletBtc?.[0]?.indirizzo || '';
}

function resetFormBtc() {
  btcForm.value = { txid: '', satoshi: null, cambioEurBtc: null, fonteCambio: '', dataOraCambio: '', indirizzoDestinatario: indirizzoBtcDefault() };
  erroreBtc.value = '';
  erroreBtcSuIndirizzo.value = false;
  indirizzoLibero.value = false;
}

function applicaTx(tx, indirizzo) {
  const output = tx.vout?.find((o) => !indirizzo || o.scriptpubkey_address === indirizzo);
  if (!output) { erroreBtc.value = 'Transazione trovata, ma nessun output verso questo indirizzo'; return; }
  if (tx.status?.block_time) btcForm.value.dataOraCambio = new Date(tx.status.block_time * 1000).toISOString();
  btcForm.value.satoshi = output.value;
  btcForm.value.txid = tx.txid;
  if (!btcForm.value.indirizzoDestinatario) btcForm.value.indirizzoDestinatario = output.scriptpubkey_address;
}

// F4: legge TXID/orario/satoshi dalla blockchain pubblica invece dell'inserimento manuale.
// Con TXID già inserito, legge quella transazione. Senza TXID ma con indirizzo compilato,
// cerca l'ultima transazione ricevuta su quell'indirizzo e la propone. Il controllo bech32
// lato client dà un errore immediato invece di un 400 remoto.

async function leggiDaBlockchain() {
  if (!btcForm.value.txid && !btcForm.value.indirizzoDestinatario) return;
  erroreBtcSuIndirizzo.value = !btcForm.value.txid;
  if (!btcForm.value.txid && indirizzoBech32NonValido(btcForm.value.indirizzoDestinatario)) {
    erroreBtc.value = 'Indirizzo non valido: un indirizzo bc1... non contiene 1, b, i, o (probabile errore di trascrizione)';
    return;
  }
  caricandoTx.value = true;
  erroreBtc.value = '';
  try {
    if (btcForm.value.txid) {
      const tx = await api.txBlockchain(btcForm.value.txid);
      applicaTx(tx, btcForm.value.indirizzoDestinatario);
    } else {
      const txs = await api.txPerIndirizzo(btcForm.value.indirizzoDestinatario);
      if (!txs.length) { erroreBtc.value = 'Nessuna transazione trovata su questo indirizzo'; return; }
      applicaTx(txs[0], btcForm.value.indirizzoDestinatario);
    }
  } catch (err) {
    erroreBtc.value = err.message;
  } finally {
    caricandoTx.value = false;
  }
}

// F5: cambio storico EUR/BTC da CoinGecko alla data del pagamento (resta modificabile a mano).
async function recuperaCambio() {
  if (!dataFattura.value) return;
  caricandoCambio.value = true;
  erroreBtc.value = '';
  try {
    const dati = await api.cambioStoricoBtc(dataFattura.value);
    const eur = dati.market_data?.current_price?.eur;
    if (eur) {
      btcForm.value.cambioEurBtc = eur;
      btcForm.value.fonteCambio = 'CoinGecko';
      if (!btcForm.value.dataOraCambio) btcForm.value.dataOraCambio = dataFattura.value;
    } else {
      erroreBtc.value = 'CoinGecko: nessun dato di cambio per questa data';
    }
  } catch (err) {
    erroreBtc.value = err.message;
  } finally {
    caricandoCambio.value = false;
  }
}

async function registraPagamentoBtc() {
  registrandoBtc.value = true;
  erroreBtc.value = '';
  try {
    const risultato = await api.confermaPagamentoBtcFattura(
      fatturaGenerata.value.anno, fatturaGenerata.value.mese, fatturaGenerata.value.clienteId,
      new Date().toISOString().slice(0, 10), btcForm.value,
    );
    fatturaGenerata.value = risultato.fattura;
    if (btcForm.value.indirizzoDestinatario) localStorage.setItem('indirizzoBtcUltimo', btcForm.value.indirizzoDestinatario);
    mostraFormBtc.value = false;
    resetFormBtc();
  } catch (err) {
    erroreBtc.value = err.message;
  } finally {
    registrandoBtc.value = false;
  }
}

// Dati anagrafici ancora vuoti: un solo popup prima di scaricare o inviare. Il controllo completo resta quello del backend.
const popupDati = ref(null); // { mancanti, clienteDenominazione, risolvi }
async function datiCompleti() {
  let esito;
  try { esito = await api.datiMancantiFattura(anno.value, mese.value, clienteId.value); } catch { return true; }
  if (!esito.mancanti?.length) return true;
  return new Promise((risolvi) => { popupDati.value = { ...esito, risolvi: (v) => { popupDati.value = null; risolvi(v); } }; });
}

// Anagrafica appena completata: anteprima e riepilogo d'invio la usano subito, senza ricaricare la pagina.
async function datiSalvati() {
  try { config.value = await api.getConfig(); } catch { /* resta quella già letta: il backend ripete il controllo */ }
  popupDati.value?.risolvi(true);
}

let inScaricoXml = false;
async function scaricaXml() {
  if (inScaricoXml) return; // un doppio clic non apre due popup «Completa i dati»
  inScaricoXml = true;
  try {
    if (!(await datiCompleti())) return;
    window.open(api.urlDownloadXml(anno.value, mese.value, clienteId.value), '_blank');
  } finally { inScaricoXml = false; }
}

// L'ultima ricevuta (ricevuteSdi è ordinata più recente prima) è una notifica di
// scarto: un nuovo invio è un vero REinvio, non il primo. Chiede conferma esplicita
// perché consuma comunque un nuovo ProgressivoInvio SDI.
const ultimoScarto = computed(() => { const r = ricevutaAttuale(fatturaGenerata.value, ricevuteSdi.value); return r?.tipo === 'NS' ? r : null; });

// Fattura accettata dallo SDI: emessa e non più modificabile per legge (Circolare
// Agenzia Entrate 13/E/2018). Stesso criterio del backend in invoiceRoutes.js.
const fatturaAccettataSdi = computed(() =>
  fatturaGenerata.value?.importataDaStorico || ricevuteSdi.value.some((r) => TIPI_ACCETTAZIONE_SDI.has(r.tipo))
);

// Riepilogo mostrato prima di ogni invio allo SDI: l'invio è un atto fiscale e non si ritira.
// Dati del documento che parte davvero (fattura o nota di credito), non dell'anteprima.
function riepilogoInvioSdi(f, notaCredito = false) {
  const doc = notaCredito ? f?.notaCredito : f;
  if (!doc) { avvisa('Documento non disponibile: ricarica la pagina e riprova.', { titolo: 'Invio non possibile' }); return null; }
  const importo = Number.isFinite(doc.nettoAPagare) ? formattaEuro(doc.nettoAPagare) : 'non disponibile';
  const numero = doc.numero ?? 'non disponibile';
  const data = dataIt(doc.data) || 'non disponibile';
  const destinatario = config.value?.pec?.destinatarioSdi || 'indirizzo SDI predefinito';
  return `${notaCredito ? 'Nota di credito' : 'Fattura'} n. ${numero}\nCliente: ${clienteCorrente.value?.denominazione || '—'}\nImporto: ${importo}\nData: ${data}\nDestinatario: ${destinatario}`;
}
let inConfermaInvio = false;

async function inviaPec() {
  if (inConfermaInvio || inviandoPec.value) return;
  inConfermaInvio = true;
  try {
    if (!(await datiCompleti())) return;
    if (ultimoScarto.value) {
      const motivo = ultimoScarto.value.errori?.[0]?.descrizione ?? 'motivo non disponibile';
      if (!(await chiediConferma(`La fattura è stata scartata da SDI (${motivo}).\n\nReinviare con un nuovo numero di invio?`, { titolo: 'Fattura scartata', ok: 'Reinvia' }))) return;
    }
    // Già inviata: un secondo invio non parte mai in silenzio (l'accettata ha il pulsante disattivato).
    if (fatturaGenerata.value?.invii?.length && !ultimoScarto.value) {
      const testo = 'Questa fattura risulta già inviata allo SDI e aspetta ancora l\'esito.\n\nInviarla di nuovo?';
      if (!(await chiediConferma(testo, { titolo: 'Fattura già inviata', ok: 'Invia di nuovo' }))) return;
    }
    const riepilogo = riepilogoInvioSdi(fatturaGenerata.value);
    if (!riepilogo) return;
    if (!(await chiediConferma(`${riepilogo}\n\nL'invio non si può annullare.`, { titolo: 'Invia allo SDI', ok: 'Invia' }))) return;
  } finally {
    inConfermaInvio = false;
  }
  inviandoPec.value = true;
  esitoPec.value = '';
  try {
    const risultato = await api.inviaPec(anno.value, mese.value, clienteId.value);
    esitoPec.value = risultato.inviato ? 'Inviata con successo' : `Errore: ${risultato.errore}`;
    await caricaRicevuteSdi();
  } catch (err) {
    esitoPec.value = `Errore: ${err.message}`;
  } finally {
    inviandoPec.value = false;
  }
}

// Nota di credito TD04: azione fiscale, sempre con conferma esplicita dell'utente.
async function emettiNotaCredito() {
  const f = fatturaGenerata.value;
  const importo = importoNota.value === '' ? null : Number(importoNota.value);
  const quanto = importo == null ? 'per l\'intero importo' : `di ${importo.toFixed(2)} €`;
  if (!(await chiediConferma(`Emettere una nota di credito ${quanto} a storno della fattura n. ${f.numero}?\n\nOccuperà il prossimo numero della sequenza e non si può annullare.`, { titolo: 'Nota di credito', ok: 'Emetti' }))) return;
  lavorandoNota.value = true;
  esitoNota.value = '';
  try {
    fatturaGenerata.value = await api.emettiNotaCredito(anno.value, mese.value, clienteId.value, { importo });
  } catch (err) {
    esitoNota.value = `Errore: ${err.message}`;
  } finally {
    lavorandoNota.value = false;
  }
}

async function inviaPecNotaCredito() {
  if (inConfermaInvio || lavorandoNota.value) return;
  inConfermaInvio = true;
  try {
    const riepilogo = riepilogoInvioSdi(fatturaGenerata.value, true);
    if (!riepilogo) return;
    if (!(await chiediConferma(`${riepilogo}\n\nL'invio non si può annullare.`, { titolo: 'Invia allo SDI', ok: 'Invia' }))) return;
  } finally {
    inConfermaInvio = false;
  }
  lavorandoNota.value = true;
  esitoNota.value = '';
  try {
    const risultato = await api.inviaPecNotaCredito(anno.value, mese.value, clienteId.value);
    esitoNota.value = risultato.inviato ? 'Inviata con successo' : `Errore: ${risultato.errore}`;
    fatturaGenerata.value = await api.getFattura(anno.value, mese.value, clienteId.value);
  } catch (err) {
    esitoNota.value = `Errore: ${err.message}`;
  } finally {
    lavorandoNota.value = false;
  }
}

function inizializzaClienteId() {
  const daIndirizzo = clientiVisibili.value.find(c => c.id === route.query.cliente)?.id;
  const salvato = clientiAttivi.value.find(c => c.id === localStorage.getItem('clienteAttivoId'))?.id;
  clienteId.value = daIndirizzo ?? salvato ?? clientiAttivi.value[0]?.id ?? clientiVisibili.value[0]?.id ?? null;
}
// Cliente su cui si lavora: serve per tornarci da un disattivato aperto per consultazione.
const clienteDiLavoro = () => clientiAttivi.value.find(c => c.id === localStorage.getItem('clienteAttivoId'))?.id ?? clientiAttivi.value[0]?.id;
// Un disattivato aperto per consultazione non diventa il cliente di lavoro delle altre pagine.
watch(clienteId, (id) => { if (clientiAttivi.value.some(c => c.id === id)) { localStorage.setItem('clienteAttivoId', id); clienteAttivoId.value = id; } });

// Previsione soglia in modo manuale: aggiorna con debounce 400ms quando cambia l'importo.
watch(importoManuale, (val) => {
  clearTimeout(_previsioneDebounce);
  if (!modoManuale.value || !Number.isFinite(Number(val)) || Number(val) <= 0) {
    previsioneManuale.value = null;
    return;
  }
  _previsioneDebounce = setTimeout(async () => {
    try {
      const r = await api.anteprimaFatturaManuale(anno.value, mese.value, clienteId.value, Number(val));
      previsioneManuale.value = r.previsione ?? null;
    } catch { previsioneManuale.value = null; }
  }, 400);
});

const previsioneSogliaCorrente = computed(() =>
  modoManuale.value ? previsioneManuale.value : anteprima.value?.previsione ?? null
);

async function controllaSdi() {
  controllandoSdi.value = true;
  esitoSdi.value = '';
  try {
    const risultato = await api.controllaRicevuteSdi();
    esitoSdi.value = risultato.errore ? `Errore: ${risultato.errore}` : `${risultato.nuove} nuovo/i documento/i`;
    await caricaRicevuteSdi();
  } catch (err) {
    esitoSdi.value = `Errore: ${err.message}`;
  } finally {
    controllandoSdi.value = false;
  }
}

async function esporta() {
  await esportaPdf(anteprimaRef.value.contentDocument().body, `fattura-${anno.value}-${String(mese.value).padStart(2, '0')}.pdf`);
}

async function inviaEmail() {
  inviandoEmail.value = true;
  esitoEmail.value = '';
  try {
    const pdfBlob = await generaPdfBlob(anteprimaRef.value.contentDocument().body);
    const nomeFile = `fattura-${anno.value}-${String(mese.value).padStart(2, '0')}.pdf`;
    const oggetto = `Fattura ${fatturaGenerata.value?.numero ?? ''} — ${String(mese.value).padStart(2, '0')}/${anno.value}`;
    const corpo = `Buongiorno,\n\nin allegato la fattura relativa al mese di ${String(mese.value).padStart(2, '0')}/${anno.value}.\n\nCordiali saluti.`;
    const emailDest = clienteCorrente.value.emailFattura || clienteCorrente.value.email;
    const risultato = await inviaPdfEmail(pdfBlob, nomeFile, emailDest, oggetto, corpo, { tipo: 'fattura', anno: anno.value, mese: mese.value, clienteId: clienteId.value });
    esitoEmail.value = esitoInvioEmail(risultato);
  } catch (err) {
    esitoEmail.value = `Errore: ${err.message}`;
  } finally {
    inviandoEmail.value = false;
  }
}

// Le tre tappe della fattura. All'apertura di un mese si parte da quella giusta per lo stato della fattura;
// dopo un'azione (genera, invia) si resta dove si è.
const TAPPE = ['1 · Prepara', '2 · Emetti', '3 · Incassa'];
const tappa = ref(0);
const tappaDaAssegnare = ref(true);
// Ogni cambio di tappa fatto dall'utente (barra o pulsanti) vale più dell'assegnazione automatica a fine caricamento.
function vaiATappa(n) { tappa.value = n; tappaDaAssegnare.value = false; }

const statoSdi = computed(() => descriviStatoSdi(fatturaGenerata.value, ricevuteSdi.value));

// Menu «Altro»: azioni secondarie sulla fattura.
const altroAperto = ref(false);
const vociAltro = computed(() => [
  { value: 'xml', label: fatturaGenerata.value ? 'Scarica fattura elettronica (XML)' : 'Scarica fattura elettronica (genera prima la fattura)', disabled: !fatturaGenerata.value },
  { value: 'pdf', label: 'Scarica PDF' },
]);
function eseguiAltro(voce) {
  altroAperto.value = false;
  if (voce === 'xml') scaricaXml();
  else if (voce === 'pdf') esporta();
}

watch([anno, mese, clienteId], () => {
  tappaDaAssegnare.value = true;
  // Un indirizzo con mese o cliente segue i selettori: altrimenti ripeterlo (ricerca, link) non farebbe nulla.
  const q = route.query;
  if (route.path === '/fattura' && clienteId.value && (q.anno || q.mese || q.cliente)
    && (Number(q.anno) !== anno.value || Number(q.mese) !== mese.value || q.cliente !== clienteId.value)) {
    router.replace({ path: '/fattura', query: { anno: anno.value, mese: mese.value, cliente: clienteId.value } });
  }
  return caricaAnteprima({ azzera: true });
});
// Già su Fatture e arriva un altro indirizzo (ricerca globale, link): la vista è la stessa istanza, si riallinea a mese e cliente.
watch(() => route.fullPath, () => {
  if (route.path !== '/fattura') return;
  const q = route.query;
  // Cliente sconosciuto, o disattivato senza documenti: nessun cambio (né di mese né di cliente); l'indirizzo torna al documento attuale e si avvisa.
  // Configurazione non ancora caricata: mese e anno si applicano subito, il cliente lo legge `inizializzaClienteId`.
  const pronti = Boolean(config.value);
  if (pronti && q.cliente && !clientiVisibili.value.some((c) => c.id === q.cliente)) {
    router.replace({ path: '/fattura', query: { anno: anno.value, mese: mese.value, cliente: clienteId.value || undefined } });
    avvisa('Il cliente di quel documento non è attivo: riattivalo in Clienti per aprirlo.', { titolo: 'Cliente non disponibile' });
    return;
  }
  if (interoIn(q.anno, 1900, 2200)) annoSelezionato.value = Number(q.anno);
  if (interoIn(q.mese, 1, 12)) meseSelezionato.value = Number(q.mese);
  if (pronti && q.cliente) clienteId.value = q.cliente;
  else if (clienteCorrente.value && !clienteCorrente.value.attivo) clienteId.value = clienteDiLavoro() ?? clienteId.value;
});
// Numeri mancanti nella sequenza: avviso in pagina, non blocca l'emissione.
const numeriMancanti = ref([]);
async function caricaSequenza() {
  numeriMancanti.value = (await api.sequenzaFatture().catch(() => null))?.anomalie?.buchi ?? [];
}

async function caricaPagina() {
  erroreCaricamento.value = '';
  try {
    [config.value, valuteLista.value, documenti.value] = await Promise.all([api.getConfig(), api.valuteSupportate(), api.elencoDocumenti().catch(() => null)]);
  } catch (err) {
    erroreCaricamento.value = err?.message || 'Caricamento non riuscito.';
    return;
  }
  caricaQuota(new Date().getFullYear());
  inizializzaClienteId();
  await caricaAnteprima();
  await aggiornaMeseMinimo();
}

onMounted(() => { caricaSequenza(); return caricaPagina(); });
</script>

<template>
  <div>
    <div class="page-head">
      <div>
        <h1>Fatture</h1>
        <p>{{ modoManuale ? 'Importo e dicitura liberi' : 'Generata da Timesheet · Tariffa oraria nella scheda del cliente, in Clienti' }}</p>
      </div>
    </div>
    <p class="avviso-numerazione" v-if="numeriMancanti.length">
      Nella numerazione {{ numeriMancanti.length === 1 ? 'manca il numero' : 'mancano i numeri' }} {{ numeriMancanti.join(', ') }}.
      Verifica che non sia una fattura non ancora sincronizzata da un altro dispositivo.
    </p>
    <div class="cliente-row" v-if="clientiVisibili.length">
      <ClienteSwitcher v-model="clienteId" :clienti="vociClienti" />
    </div>
    <div class="actions fattura-azioni" style="margin-bottom:16px">
      <MonthSwitcher v-model:anno="anno" v-model:mese="mese" :mese-minimo="meseMinimo" />
    </div>

    <StatoPagina v-if="erroreCaricamento || !config || (clienteCorrente && !anteprima)" :errore="erroreCaricamento" @riprova="config ? caricaAnteprima({ azzera: true }) : caricaPagina()" />
    <StatoPagina v-else-if="!clienteCorrente" vuoto="Non c'è ancora nessun cliente attivo a cui intestare la fattura." azione="Aggiungi il primo cliente" verso="/clienti" />
    <div class="two-col fattura-colonne" v-if="anteprima && config && clienteCorrente">
      <div :data-guida="['fattura-prepara', 'fattura-emetti', 'fattura-incassa'][tappa]">
        <TabbarPassi :passi="TAPPE" :model-value="tappa" @update:model-value="vaiATappa" />
        <p class="stato-sdi" data-stato-sdi>
          <strong>Stato SDI:</strong> {{ statoSdi }}
          <button v-if="ultimoScarto" type="button" class="btn btn-blue" :disabled="tappa === 1" @click="vaiATappa(1)">Correggi e reinvia</button>
          <small v-if="ultimoScarto && tappa === 1" class="note-legal">Sei già in Emetti: rigenera la fattura e reinvia da qui.</small>
        </p>
        <template v-if="tappa === 0">
        <div class="card" v-if="!soloFatture">
          <div class="card-head"><h2>Tipo fattura</h2></div>
          <div class="card-body" style="display:flex;gap:16px">
            <label style="display:flex;align-items:center;gap:var(--gap-sm)"><input type="radio" :value="false" v-model="modoManuale" /> Da timesheet</label>
            <label style="display:flex;align-items:center;gap:var(--gap-sm)"><input type="radio" :value="true" v-model="modoManuale" /> Importo libero</label>
          </div>
        </div>

        <div class="card" v-if="modoManuale">
          <div class="card-head"><h2>Importo e dicitura</h2></div>
          <div class="card-body" style="display:flex;flex-direction:column;gap:var(--gap-md)">
            <div class="field">
              <label>Importo (€)</label>
              <input type="number" step="0.01" min="0" v-model="importoManuale" :class="{ 'campo-non-valido': !importoValido }" />
              <small v-if="!importoValido" class="nota-errore">Deve essere un numero maggiore di zero.</small>
            </div>
            <div class="field">
              <label>Descrizione</label>
              <textarea rows="3" v-model="descrizioneManuale" placeholder="Es. Consulenza informatica mese di..." style="resize:vertical;font-family:inherit"></textarea>
            </div>
          </div>
        </div>

        <div class="card">
          <div class="card-head"><h2>Calcolo compenso</h2></div>
          <div class="card-body">
            <table class="data-table">
              <tr v-if="!modoManuale && (!fatturaGenerata || fatturaGenerata.oreTotali != null)"><td>Ore totali mensili</td><td style="text-align:right">{{ (fatturaGenerata?.oreTotali ?? anteprima.totaleOre).toFixed(2) }}</td></tr>
              <tr v-if="!modoManuale && (!fatturaGenerata || fatturaGenerata.tariffaOraria != null)"><td>Tariffa oraria</td><td style="text-align:right">€ {{ (fatturaGenerata?.tariffaOraria ?? clienteCorrente.tariffaOraria).toFixed(2) }}</td></tr>
              <tr><td>Imponibile</td><td style="text-align:right">€ {{ anteprimaEffettiva.imponibile.toFixed(2) }}</td></tr>
              <tr v-if="anteprimaEffettiva.rivalsaInps > 0"><td>Rivalsa INPS 4%</td><td style="text-align:right">€ {{ anteprimaEffettiva.rivalsaInps.toFixed(2) }}</td></tr>
              <tr v-else><td>Rivalsa INPS</td><td style="text-align:right">assente</td></tr>
              <tr v-if="anteprimaEffettiva.bolloApplicabile"><td>Bollo virtuale (&gt; {{ config.fatturazione.sogliaBolloVirtuale }}€)</td><td style="text-align:right">€ {{ anteprimaEffettiva.bollo.toFixed(2) }}</td></tr>
            </table>
            <div class="stat accent" style="margin-top:14px">
              <div class="label">Netto da pagare</div>
              <div class="value">€ {{ anteprimaEffettiva.nettoAPagare.toFixed(2) }}</div>
            </div>
          </div>
        </div>

        <div class="note-legal nota-regime">
          Operazione in regime forfettario, come previsto dalla legge.<AiutoTermine termine="regimeForfettario" />
          <span v-if="anteprimaEffettiva.bolloApplicabile">Imposta di bollo assolta in modalità virtuale ai sensi DM 17/06/2014.</span>
        </div>

        <div class="card">
          <div class="card-head"><h2>Dati della fattura</h2></div>
          <div class="card-body" style="display:flex;flex-direction:column;gap:var(--gap-md)">
            <div class="field">
              <label>Data fattura</label>
              <DateField v-model="dataFattura" titolo="Data fattura" descrizione="Data di emissione della fattura definitiva" :disabled="fatturaAccettataSdi" />
            </div>
            <component :is="registro.fatturaDuplica" v-if="registro.fatturaDuplica && fatturaGenerata" :fattura="fatturaGenerata" :anno="anno" :mese="mese" :cliente-id="clienteId" :clienti="clientiAttivi" @duplica="duplicaIn" />
            <component :is="registro.fatturaRate" v-if="registro.fatturaRate" :model-value="rate" :totale="anteprimaEffettiva.nettoAPagare" :data-fattura="dataFattura" :generata="Boolean(fatturaGenerata)" :disabled="fatturaAccettataSdi" :senza-pagamento="!datiFattura?.pagamento" @update:model-value="rate = $event; rateToccate = true" />
            <div class="field" v-if="fatturaGenerata">
              <label>Scadenza pagamento</label>
              <DateField v-model="dataScadenzaPagamento" titolo="Scadenza pagamento" descrizione="Termine entro cui il cliente deve saldare" :disabled="salvandoScadenza || Boolean(fatturaGenerata.rate?.length)" @change="salvaScadenzaPagamento" />
              <small v-if="fatturaGenerata.rate?.length" class="note-legal">Fattura con pagamento a rate: ogni rata ha la sua scadenza, questo campo non si usa.</small>
              <small v-else class="note-legal">Termine commerciale, non fiscale: modificabile anche a fattura già emessa. Compare nel file della fattura elettronica se la fattura non è ancora stata inviata.<AiutoTermine termine="datiPagamento" /></small>
            </div>
            <div v-if="!fatturaAccettataSdi" class="field">
              <label>Controvalore in valuta estera</label>
              <div style="display:flex;gap:var(--gap-sm)">
                <SelectField titolo="Controvalore in valuta estera" descrizione="Valuta in cui indicare il corrispettivo nella causale" v-model="valutaFatturaCodice" style="flex:1">
                  <option value="">EUR (default)</option>
                  <option v-for="v in valuteLista" :key="v.codice" :value="v.codice">{{ v.codice }} — {{ v.nome }}</option>
                </SelectField>
                <button v-if="valutaFatturaCodice" class="btn btn-blue" :disabled="caricandoCambioFattura" @click="recuperaCambioFattura">{{ caricandoCambioFattura ? '…' : 'Recupera cambio' }}</button>
              </div>
              <div v-if="valutaFatturaCambio && valutaFatturaCodice" style="display:flex;gap:var(--gap-sm);align-items:center;margin-top:var(--gap-sm)">
                <input v-model.number="valutaFatturaCambio" type="number" min="0" step="0.0001" style="flex:1" />
                <small class="note-legal" style="flex:2">{{ valutaFatturaFonte }} del {{ valutaFatturaDataQuotazione }} — quantità di {{ valutaFatturaCodice }} per 1 EUR. Modificabile.</small>
              </div>
              <span v-if="erroreCambioFattura" class="note-legal" style="color:var(--warn)">{{ erroreCambioFattura }}</span>
              <small class="note-legal">Gli importi della fattura restano in euro: con una valuta estera la causale dell'XML riporta il corrispettivo nella valuta, con cambio e fonte, congelati alla generazione. Invia la data a Banca d'Italia (servizio esterno).</small>
            </div>
            <button type="button" class="btn btn-ok" @click="vaiATappa(1)">Avanti: Emetti</button>
          </div>
        </div>
        </template>
        <template v-else-if="tappa === 1">
        <div class="card">
          <div class="card-head"><h2>Emetti</h2></div>
          <div class="card-body" style="display:flex;flex-direction:column;gap:var(--gap-md)">
            <button class="btn btn-primary" :disabled="nuovaBloccata || fatturaAccettataSdi || (modoManuale && (!importoValido || !descrizioneManuale))" @click="generaFattura()">
              {{ fatturaGenerata ? `Rigenera fattura n. ${fatturaGenerata.numero ?? ''}` : 'Genera fattura' }}
            </button>
            <small v-if="nuovaBloccata" class="note-legal">Cliente disattivato: non si creano fatture nuove. Per farlo riattivalo in <router-link to="/clienti">Clienti</router-link>.</small>
            <small v-else-if="!fatturaAccettataSdi && modoManuale && (!importoValido || !descrizioneManuale)" class="note-legal">Per generare la fattura completa importo e descrizione nella tappa Prepara. <button type="button" class="btn btn-blue" @click="vaiATappa(0)">Vai a Prepara</button></small>
            <small v-if="!fatturaGenerata" class="note-legal">Verifica imponibile, rivalsa INPS e bollo prima di emettere: dopo l'invio allo SDI la fattura non si modifica.</small>
            <small v-if="fatturaAccettataSdi" class="note-legal">Fattura accettata dallo SDI: emessa e non più modificabile. Per correggere un errore, emetti una nota di credito (card sotto).</small>
            <small v-else-if="!fatturaGenerata && previsioneSogliaCorrente?.livelloUscita === 'uscitaImmediata'" class="note-legal" style="color:var(--warn)">⚠️ Con questa fattura supereresti i 100.000 €: se incassata nell'anno il regime cessa immediatamente. Sarà chiesta conferma.</small>
            <small v-else-if="!fatturaGenerata && (previsioneSogliaCorrente?.livelloSoglia === 'oltre' || previsioneSogliaCorrente?.livelloSoglia === 'vicino' || previsioneSogliaCorrente?.livelloLimitePersonale === 'vicino' || previsioneSogliaCorrente?.livelloLimitePersonale === 'oltre')" class="note-legal" style="color:var(--warn)">Attenzione: con questa fattura ti avvicini o superi la soglia forfettaria{{ previsioneSogliaCorrente?.livelloSoglia === 'oltre' ? ' — sarà chiesta conferma' : '' }}.</small>
            <button class="btn" :class="ultimoScarto ? 'btn-warn' : 'btn-ok'" :disabled="!fatturaGenerata || inviandoPec || fatturaAccettataSdi" @click="inviaPec">
              {{ inviandoPec ? 'Invio…' : (ultimoScarto ? 'Fattura scartata: reinvia a SDI' : 'Invia PEC a SDI') }}
            </button>
            <span v-if="esitoPec" class="badge-mono">{{ esitoPec }}</span>
            <button class="btn btn-blue" :disabled="!fatturaGenerata || !(clienteCorrente.emailFattura || clienteCorrente.email) || inviandoEmail" @click="inviaEmail">
              {{ inviandoEmail ? 'Preparo…' : 'Invia email al cliente' }}
            </button>
            <small v-if="fatturaGenerata && !(clienteCorrente.emailFattura || clienteCorrente.email)" class="note-legal">Aggiungi l'email del cliente in <router-link to="/clienti">Clienti</router-link> per abilitare l'invio.</small>
            <span v-if="esitoEmail" class="badge-mono">{{ esitoEmail }}</span>
            <button type="button" class="btn btn-blue" @click="altroAperto = true">Altro</button>
            <ListaPopup v-if="altroAperto" titolo="Altro" descrizione="Altre azioni sulla fattura" :voci="vociAltro" @conferma="eseguiAltro" @chiudi="altroAperto = false" />
          </div>
        </div>

        <div v-if="fatturaGenerata && fatturaAccettataSdi" class="card">
          <div class="card-head"><h2>Nota di credito</h2></div>
          <div class="card-body" style="display:flex;flex-direction:column;gap:var(--gap-md)">
            <template v-if="fatturaGenerata.notaCredito">
              <p class="note-legal">
                Nota n. {{ fatturaGenerata.notaCredito.numero }} del {{ dataIt(fatturaGenerata.notaCredito.data) }}:
                storno di {{ fatturaGenerata.notaCredito.nettoAPagare.toFixed(2) }} € sulla fattura n. {{ fatturaGenerata.numero }}.
              </p>
              <p v-if="daRimborsareNota > 0" class="note-legal" style="color:var(--warn)">
                Il cliente aveva già pagato: da rimborsare {{ daRimborsareNota.toFixed(2) }} €. I ricavi per cassa non cambiano finché il rimborso non incide sull'anno dell'incasso: verifica col commercialista.
              </p>
              <a class="btn btn-blue" :href="api.urlDownloadXmlNotaCredito(anno, mese, clienteId)" target="_blank">Scarica XML nota di credito</a>
              <button class="btn btn-ok" :disabled="lavorandoNota" @click="inviaPecNotaCredito">{{ lavorandoNota ? 'Invio…' : 'Invia PEC a SDI' }}</button>
              <small v-if="fatturaGenerata.notaCredito.invii.length" class="note-legal">Tentativi di invio: {{ fatturaGenerata.notaCredito.invii.length }}.</small>
            </template>
            <template v-else>
              <div class="field">
                <label for="importo-nota">Importo da stornare (vuoto = intera fattura)</label>
                <input id="importo-nota" v-model="importoNota" type="number" min="0.01" step="0.01" :max="fatturaGenerata.imponibile" :placeholder="fatturaGenerata.imponibile.toFixed(2)" />
              </div>
              <button class="btn btn-warn" :disabled="lavorandoNota" @click="emettiNotaCredito">Emetti nota di credito</button>
              <small class="note-legal">Una sola nota per fattura. Prende il prossimo numero della sequenza.</small>
            </template>
            <span v-if="esitoNota" class="badge-mono">{{ esitoNota }}</span>
          </div>
        </div>

        <div class="card">
          <div class="card-head"><h2>Esito SDI</h2></div>
          <div class="card-body" style="display:flex;flex-direction:column;gap:var(--gap-md)">
            <p class="note-legal" v-if="config.sdi.pollingAbilitato">
              Controllo automatico periodico attivo in background. Usa questo bottone per un controllo immediato:
              scarica ricevute/notifiche/fattura firmata {{ capacita.cartellaLibera ? 'nella cartella archivio configurata in Impostazioni' : 'nell\'archivio dell\'app' }}.
            </p>
            <p class="note-legal" v-else>
              Controllo ricevute SDI disattivato in Impostazioni&nbsp;&gt;&nbsp;PEC.
            </p>
            <button class="btn btn-blue" :disabled="controllandoSdi || !config.sdi.pollingAbilitato" @click="controllaSdi">
              {{ controllandoSdi ? 'Controllo…' : 'Controlla ora' }}
            </button>
            <span v-if="esitoSdi" class="badge-mono">{{ esitoSdi }}</span>

            <ul v-if="fatturaGenerata && ricevuteSdi.length" style="list-style:none;padding:0;margin:var(--gap-sm) 0 0;display:flex;flex-direction:column;gap:var(--gap-sm)">
              <li v-for="r in ricevuteSdi" :key="r.nomeFile" style="display:flex;flex-direction:column;gap:var(--gap-sm);font-size:var(--font-size-sm)">
                <div style="display:flex;justify-content:space-between;gap:var(--gap-sm)">
                  <span>{{ r.descrizione }}</span>
                  <span class="badge-mono">{{ new Date(r.data).toLocaleString('it-IT', { day: '2-digit', month: '2-digit', year: 'numeric', hour: '2-digit', minute: '2-digit' }) }}</span>
                </div>
                <div v-for="(e, i) in r.errori" :key="i" style="background:var(--warn-bg);border:1px solid var(--warn);border-radius:var(--radius-sm);padding:var(--gap-sm);font-size:var(--font-size-xs);display:flex;flex-direction:column;gap:var(--gap-sm);color:var(--ink)">
                  <span><strong>{{ e.codice }}</strong> — {{ e.descrizione }}</span>
                  <span v-if="e.dettaglio" style="opacity:.85">{{ e.dettaglio }}</span>
                  <span v-else-if="e.suggerimento" style="opacity:.75">{{ e.suggerimento }}</span>
                </div>
              </li>
            </ul>
            <p v-else class="note-legal" style="opacity:.5">
              {{ fatturaGenerata ? 'Nessuna ricevuta SDI archiviata per questa fattura.' : 'Genera prima la fattura per vedere la cronologia ricevute.' }}
            </p>
          </div>
        </div>
        </template>
        <template v-else>
        <div class="card">
          <div class="card-head"><h2>Incassa</h2></div>
          <div class="card-body" style="display:flex;flex-direction:column;gap:var(--gap-md)">
            <p v-if="!fatturaGenerata?.pagamenti?.length" class="note-legal">Nessun incasso registrato per questa fattura.</p>
            <div class="field" v-if="fatturaGenerata?.pagamenti?.length">
              <label>Pagamenti registrati {{ fatturaGenerata.residuo > 0 ? `(residuo ${formattaEuro(fatturaGenerata.residuo)})` : '(saldata)' }}</label>
              <ul class="lista-piatta">
                <li v-for="(p, i) in fatturaGenerata.pagamenti" :key="i" class="pagamento">
                  <div class="pagamento-main">
                    <span class="pagamento-data">{{ formattaData(p.data) }}</span>
                    <strong class="pagamento-importo">{{ formattaEuro(p.importo) }}</strong>
                    <button type="button" class="btn-icon btn-icon-warn" title="Elimina pagamento" aria-label="Elimina pagamento" @click="eliminaPagamento(i)">
                      <svg viewBox="0 0 24 24" width="14" height="14" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M3 6h18M8 6V4h8v2M19 6l-1 14H6L5 6M10 11v6M14 11v6"/></svg>
                    </button>
                  </div>
                  <div class="pagamento-metodo">
                    <span>Metodo</span>
                    <SelectField titolo="Metodo di incasso" descrizione="Riportato nell'export per il commercialista" :aria-label="`Metodo dell'incasso del ${formattaData(p.data)}`" :model-value="p.btc ? 'BTC' : (p.metodo ?? '')" :disabled="Boolean(p.btc)" @update:model-value="salvaMetodo(i, $event)">
                      <option value="">Non indicato (nell'export: bonifico)</option>
                      <option v-for="[codice, nome] in METODI_INCASSO" :key="codice" :value="codice" :disabled="codice === 'BTC' && !p.btc">{{ codice === 'BTC' && !p.btc ? 'Bitcoin (solo con «Registra incasso in BTC»)' : nome }}</option>
                    </SelectField>
                  </div>
                  <small v-if="p.btc" class="note-legal">Incasso in BTC: il metodo non si cambia.</small>
                  <a v-if="p.btc" class="chip-tx" :href="`https://mempool.space/tx/${p.btc.txid}`" target="_blank" rel="noopener" :title="p.btc.txid">
                    <span class="chip-tx-icon">₿</span>
                    <span class="chip-tx-id">{{ p.btc.txid.slice(0, 8) }}…{{ p.btc.txid.slice(-8) }}</span>
                    <svg viewBox="0 0 24 24" width="12" height="12" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round"><path d="M7 17 17 7M8 7h9v9"/></svg>
                  </a>
                  <span v-if="p.valuta" class="badge-mono">{{ p.valuta.importoValuta }} {{ p.valuta.codice }} · cambio {{ p.valuta.cambio }} · {{ p.valuta.fonte }}</span>
                </li>
              </ul>
            </div>
            <div class="field">
              <button v-if="!mostraFormBtc" class="btn btn-ok" :disabled="Boolean(motivoBtcDisabilitato)" :title="motivoBtcDisabilitato" @click="apriFormBtc">₿ Registra incasso in BTC</button>
              <small v-if="!mostraFormBtc && motivoBtcDisabilitato" class="note-legal">{{ motivoBtcDisabilitato }}</small>
              <ModuloPopup v-if="mostraFormBtc" titolo="Incasso in BTC" descrizione="Pagamento ricevuto in bitcoin per questa fattura" @chiudi="mostraFormBtc = false">
                <label>Indirizzo di destinazione</label>
                <div style="display:flex;gap:var(--gap-sm)">
                  <SelectField titolo="Indirizzo wallet" descrizione="Wallet che ha ricevuto il pagamento" v-if="config.walletBtc?.length && !indirizzoLibero" v-model="btcForm.indirizzoDestinatario" style="flex:1" @change="btcForm.indirizzoDestinatario === '__altro__' && (indirizzoLibero = true, btcForm.indirizzoDestinatario = '')">
                    <option v-for="w in config.walletBtc" :key="w.indirizzo" :value="w.indirizzo">{{ w.etichetta || w.indirizzo }}</option>
                    <option value="__altro__">Altro indirizzo…</option>
                  </SelectField>
                  <input v-else v-model="btcForm.indirizzoDestinatario" placeholder="il tuo indirizzo BTC che ha ricevuto il pagamento" style="flex:1" />
                  <button class="btn btn-blue" :disabled="(!btcForm.txid && !btcForm.indirizzoDestinatario) || caricandoTx" :title="btcForm.txid ? 'Leggi da blockchain' : 'Trova ultima transazione ricevuta su questo indirizzo'" @click="leggiDaBlockchain">
                    <span v-if="caricandoTx">…</span>
                    <svg v-else viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round"><circle cx="11" cy="11" r="7"/><line x1="21" y1="21" x2="16.65" y2="16.65"/></svg>
                  </button>
                </div>
                <small class="note-legal">Precompilato dal wallet di default (Impostazioni). Se vuoto, prendilo dal tuo wallet o da un block explorer.</small>
                <span v-if="erroreBtc && erroreBtcSuIndirizzo" class="note-legal" style="color:var(--warn)">{{ erroreBtc }}</span>

                <label>Codice transazione<AiutoTermine termine="txid" /></label>
                <div style="display:flex;gap:var(--gap-sm)">
                  <input v-model="btcForm.txid" placeholder="64 caratteri esadecimali (lascia vuoto per cercarlo dall'indirizzo)" style="flex:1" />
                  <button class="btn btn-blue" :disabled="(!btcForm.txid && !btcForm.indirizzoDestinatario) || caricandoTx" :title="btcForm.txid ? 'Leggi da blockchain' : 'Trova ultima transazione ricevuta su questo indirizzo'" @click="leggiDaBlockchain">
                    <span v-if="caricandoTx">…</span>
                    <svg v-else viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round"><circle cx="11" cy="11" r="7"/><line x1="21" y1="21" x2="16.65" y2="16.65"/></svg>
                  </button>
                </div>
                <small class="note-legal">Con il codice: legge quella transazione. Senza codice: cerca l'ultima ricevuta sull'indirizzo sopra. Invia dati a <a href="https://mempool.space" target="_blank" rel="noopener">mempool.space</a> (servizio esterno, vedi IP).</small>
                <span v-if="erroreBtc && !erroreBtcSuIndirizzo" class="note-legal" style="color:var(--warn)">{{ erroreBtc }}</span>

                <label>Importo ricevuto (satoshi)<AiutoTermine termine="satoshi" /></label>
                <input v-model.number="btcForm.satoshi" type="number" min="1" step="1" />

                <label>Cambio EUR/BTC</label>
                <div style="display:flex;gap:var(--gap-sm)">
                  <input v-model.number="btcForm.cambioEurBtc" type="number" min="0" step="0.01" style="flex:1" />
                  <button class="btn btn-blue" :disabled="caricandoCambio" @click="recuperaCambio">{{ caricandoCambio ? '…' : 'Recupera cambio' }}</button>
                </div>
                <small class="note-legal">Invia solo la data al servizio esterno (CoinGecko). Il valore resta modificabile: prevale il criterio concordato col cliente.</small>

                <label>Fonte cambio</label>
                <input v-model="btcForm.fonteCambio" placeholder="es. Kraken, CoinGecko" />

                <label>Data e ora del cambio<AiutoTermine termine="dataCambio" /></label>
                <input v-model="btcForm.dataOraCambio" placeholder="es. 2026-03-31T10:30:00" />

                <span v-if="btcForm.satoshi && btcForm.cambioEurBtc" class="badge-mono">
                  ≈ {{ formattaEuro((btcForm.satoshi / 1e8) * btcForm.cambioEurBtc) }}
                </span>
                <small v-if="btcForm.satoshi && btcForm.cambioEurBtc && daAccantonare((btcForm.satoshi / 1e8) * btcForm.cambioEurBtc, new Date().getFullYear()) != null" class="note-legal">
                  Da accantonare per le tasse: {{ formattaEuro(daAccantonare((btcForm.satoshi / 1e8) * btcForm.cambioEurBtc, new Date().getFullYear())) }}
                </small>

                <template #azioni>
                  <button class="btn btn-ok" :disabled="registrandoBtc" @click="registraPagamentoBtc">{{ registrandoBtc ? 'Registro…' : 'Registra' }}</button>
                  <button class="btn btn-warn" @click="mostraFormBtc = false">Annulla</button>
                </template>
              </ModuloPopup>
            </div>
            <div class="field">
              <button v-if="!mostraFormValuta" class="btn btn-ok" :disabled="Boolean(motivoBtcDisabilitato)" :title="motivoBtcDisabilitato" @click="apriFormValuta">€ Registra incasso in valuta estera</button>
              <small v-if="!mostraFormValuta && motivoBtcDisabilitato" class="note-legal">{{ motivoBtcDisabilitato }}</small>
              <ModuloPopup v-if="mostraFormValuta" titolo="Incasso in valuta estera" descrizione="Pagamento ricevuto in una valuta diversa dall'euro" @chiudi="mostraFormValuta = false">
                <label>Valuta</label>
                <SelectField titolo="Valuta" descrizione="Valuta in cui è stato ricevuto il pagamento" v-model="valutaForm.codice">
                  <option v-for="v in valuteLista" :key="v.codice" :value="v.codice">{{ v.codice }} — {{ v.nome }}</option>
                </SelectField>

                <label>Importo ricevuto (nella valuta)</label>
                <input v-model.number="valutaForm.importoValuta" type="number" min="0" step="0.01" />

                <label>Cambio (quantità di valuta per 1 EUR)</label>
                <div style="display:flex;gap:var(--gap-sm)">
                  <input v-model.number="valutaForm.cambio" type="number" min="0" step="0.0001" style="flex:1" />
                  <button class="btn btn-blue" :disabled="!valutaForm.codice || caricandoCambioValuta" @click="recuperaCambioIncasso">{{ caricandoCambioValuta ? '…' : 'Recupera cambio' }}</button>
                </div>
                <small class="note-legal">Invia la data della fattura a Banca d'Italia. Il valore resta modificabile. Convenzione: quantità di {{ valutaForm.codice?.toUpperCase() || 'valuta' }} per 1 EUR.</small>

                <label>Fonte cambio</label>
                <input v-model="valutaForm.fonte" placeholder="es. Banca d'Italia" />

                <label>Data quotazione</label>
                <DateField v-model="valutaForm.dataQuotazione" titolo="Data quotazione" descrizione="Giorno a cui si riferisce il cambio" />

                <span v-if="valutaForm.importoValuta && valutaForm.cambio && valutaForm.cambio > 0" class="badge-mono">
                  ≈ {{ formattaEuro(valutaForm.importoValuta / valutaForm.cambio) }}
                </span>
                <small v-if="valutaForm.importoValuta && valutaForm.cambio > 0 && daAccantonare(valutaForm.importoValuta / valutaForm.cambio, new Date().getFullYear()) != null" class="note-legal">
                  Da accantonare per le tasse: {{ formattaEuro(daAccantonare(valutaForm.importoValuta / valutaForm.cambio, new Date().getFullYear())) }}
                </small>
                <span v-if="erroreValuta" class="note-legal" style="color:var(--warn)">{{ erroreValuta }}</span>

                <template #azioni>
                  <button class="btn btn-ok" :disabled="registrandoValuta" @click="registraPagamentoValuta">{{ registrandoValuta ? 'Registro…' : 'Registra' }}</button>
                  <button class="btn btn-warn" @click="mostraFormValuta = false">Annulla</button>
                </template>
              </ModuloPopup>
            </div>
          </div>
        </div>
        </template>
      </div>

      <div style="min-width:0">
        <TemplateStampa v-if="datiFattura" ref="anteprimaRef" :template-id="templateIdFattura" :dati="datiFattura" />
      </div>
    </div>

    <div v-if="avvisoModale" class="modal-overlay" @click.self="avvisoModale = ''">
      <div class="modal-box">
        <h2>₿ Incasso in BTC</h2>
        <p>{{ avvisoModale }}</p>
        <div class="modal-actions">
          <button type="button" class="btn btn-primary" @click="avvisoModale = ''">Ho capito</button>
        </div>
      </div>
    </div>
    <CompletaDatiPopup v-if="popupDati" :mancanti="popupDati.mancanti" :cliente-id="clienteId" :cliente-denominazione="popupDati.clienteDenominazione" :cliente-estero="popupDati.clienteEstero" @salvato="datiSalvati" @chiudi="popupDati.risolvi(false)" />
  </div>
</template>

<style scoped>
.lista-piatta { list-style: none; padding: 0; margin: 0; display: flex; flex-direction: column; gap: 8px; }
.pagamento { display: flex; flex-direction: column; align-items: flex-start; gap: 8px; background: var(--ground); border: 1px solid var(--line); border-radius: var(--radius-md); padding: 10px 12px; }
.pagamento-metodo { display: flex; align-items: center; gap: var(--gap-sm); width: 100%; }
.pagamento-metodo .select-field { flex: 1; min-width: 0; }
.pagamento-main { display: flex; align-items: center; gap: var(--gap-md); width: 100%; }
.pagamento-data { color: var(--ink-soft); font-size: var(--font-size-sm); }
.pagamento-importo { flex: 1; font-size: var(--font-size-md); color: var(--ink); }
.btn-icon-warn { width: 28px; height: 28px; background: var(--btn-warn-bg); color: var(--btn-warn-ink); border-color: var(--btn-warn-line); }
.btn-icon-warn:hover:not(:disabled) { background: color-mix(in srgb, var(--btn-warn-bg) 85%, var(--btn-warn-ink)); }
.chip-tx { display: inline-flex; align-items: center; gap: 6px; max-width: 100%; padding: 3px 10px 3px 4px; border-radius: var(--radius-pill); background: var(--btn-primary-bg); border: 1px solid var(--btn-primary-line); color: var(--btn-primary-ink); font-size: var(--font-size-xs); text-decoration: none; }
.chip-tx:hover { filter: brightness(.96); }
.chip-tx-icon { display: inline-flex; align-items: center; justify-content: center; width: 20px; height: 20px; border-radius: var(--radius-circle); background: var(--btn-primary-ink); color: var(--btn-primary-bg); font-weight: 700; font-size: var(--font-size-xs); }
.chip-tx-id { font-family: 'IBM Plex Mono', monospace; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.stato-sdi { display: flex; align-items: center; flex-wrap: wrap; gap: var(--gap-sm); margin: 0 0 var(--gap-card); }
.nota-regime { margin-bottom: var(--gap-card); }
/* Moduli a sinistra e anteprima a destra; se l'anteprima diventa illeggibile va sotto, a tutta larghezza. */
.fattura-colonne { display: flex; flex-wrap: wrap; align-items: flex-start; gap: var(--gap-card); }
.fattura-colonne > :first-child { flex: 1 1 var(--larghezza-moduli-fattura); min-width: 0; }
.fattura-colonne > :last-child { flex: 999 1 var(--larghezza-anteprima-min); min-width: 0; }
</style>

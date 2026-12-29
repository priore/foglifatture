<script setup>
import { ref, onMounted } from 'vue';
import { api } from '../services/api.js';
import { capacita } from '../composables/useCapacita.js';
import { PROVIDER_AI } from '../../../backend/src/lib/informativaAi.js';

// Pagina informativa privacy: testo statico (app locale, single-user) + termini d'uso dal backend.
const termini = ref(null);
const desktop = () => capacita.piattaforma === 'desktop';
// Stessa cascata del router AI; i programmi a riga di comando esistono solo dove si possono eseguire.
const providerAi = () => PROVIDER_AI.filter((p) => capacita.aiCli || p.tipo !== 'cli');
onMounted(async () => { termini.value = await api.getTermini().catch(() => null); });
</script>

<template>
  <div>
    <div class="page-head">
      <div><h1>Privacy e trattamento dati</h1><p>Informativa sulla gestione dei dati in questa applicazione</p></div>
    </div>

    <div class="card">
      <div class="card-head"><h2>1. Titolare del trattamento</h2></div>
      <div class="card-body">
        <p>Il titolare del trattamento è il libero professionista/consulente che utilizza l'applicazione in qualità di operatore unico (dati identificativi configurati in Impostazioni → Fornitore). L'app è ad uso strettamente personale: non esiste un servizio multi-utente, non ci sono account di terzi né un backend condiviso in cloud.</p>
      </div>
    </div>

    <div class="card">
      <div class="card-head"><h2>2. Natura dell'applicazione</h2></div>
      <div class="card-body">
        <p v-if="!desktop()">Fogli &amp; Fatture è un'app eseguita sul dispositivo dell'operatore, utilizzata per la gestione di timesheet mensili e la fatturazione elettronica in regime forfettario verso più clienti. Non è un servizio SaaS: i dati dell'archivio non vengono inviati a server dell'autore del software. Escono dal dispositivo solo verso i servizi elencati al punto 4.</p>
        <p v-else>Fogli &amp; Fatture è un'applicazione eseguita localmente sulla macchina dell'operatore (<code>localhost:1969</code>), utilizzata per la gestione di timesheet mensili e la fatturazione elettronica in regime forfettario verso più clienti. Non è un servizio SaaS: i dati dell'archivio non vengono inviati a server dell'autore del software. Escono dalla macchina solo verso i servizi elencati al punto 4.</p>
      </div>
    </div>

    <div class="card">
      <div class="card-head"><h2>3. Dati trattati e finalità</h2></div>
      <div class="card-body">
        <table class="tbl-privacy">
          <thead><tr><th>Categoria dati</th><th>Esempi</th><th>Finalità</th></tr></thead>
          <tbody>
            <tr><td>Dati del fornitore (titolare)</td><td>Ragione sociale, P.IVA/CF, indirizzo, regime fiscale</td><td>Compilazione fattura elettronica FatturaPA</td></tr>
            <tr><td>Dati dei clienti</td><td>Ragione sociale, P.IVA/CF, indirizzo, codice destinatario/PEC</td><td>Emissione fatture verso ciascun cliente</td></tr>
            <tr><td>Ore lavorate (timesheet)</td><td>Date, ore giornaliere per cliente</td><td>Calcolo del compenso e generazione fattura pro-forma</td></tr>
            <tr><td>Fatture emesse</td><td>Numero, data, importo, descrizione, XML FatturaPA</td><td>Adempimento fiscale, invio a SDI, storico</td></tr>
            <tr><td>Credenziali PEC</td><td>Indirizzo, password casella PEC (SMTP/IMAP)</td><td>Invio fatture a SDI e ricezione ricevute di consegna/esito</td></tr>
            <tr><td>Ricevute SDI</td><td>Notifiche di consegna/scarto/esito (RC/NS/MC/NE/EC/DT/AT)</td><td>Verifica dell'esito di consegna delle fatture</td></tr>
            <tr v-if="desktop()"><td>Credenziali Google OAuth</td><td>Client ID/secret, email autorizzate</td><td>Accesso protetto all'app (solo gli indirizzi email autorizzati)</td></tr>
            <tr v-if="!desktop()"><td>Posta in uscita (opzionale)</td><td>Server, casella, password</td><td>Invio di fatture, timesheet e solleciti ai clienti</td></tr>
            <tr><td>Chiavi dei servizi AI (opzionali)</td><td>API key di Gemini, Claude, Groq</td><td>Funzioni di intelligenza artificiale descritte al punto 4</td></tr>
          </tbody>
        </table>
      </div>
    </div>

    <div class="card">
      <div class="card-head"><h2>4. Comunicazione a terzi</h2></div>
      <div class="card-body">
        <p>I dati non vengono venduti né condivisi per finalità commerciali. Raggiungono soggetti terzi quando lo richiede la legge o una funzione dell'app. Ogni servizio contattato via internet riceve anche l'indirizzo IP.</p>

        <h3>Fatture, posta e accesso</h3>
        <ul>
          <li><strong>Sistema di Interscambio (SDI)</strong> dell'Agenzia delle Entrate, tramite PEC: le fatture elettroniche, per obbligo di legge.</li>
          <li><strong>Gestore della casella PEC</strong> scelta dall'operatore (SMTP/IMAP): invio delle fatture e lettura delle ricevute.</li>
          <li v-if="desktop()"><strong>Email ai clienti</strong>: il PDF passa al programma di posta del computer, che lo spedisce con la casella configurata lì.</li>
          <li v-else><strong>Email ai clienti</strong>: con la finestra di posta del dispositivo oppure, se configurata «Posta in uscita», direttamente al server SMTP di quella casella (destinatari, testo e allegati).</li>
          <li v-if="desktop()"><strong>Google</strong>, solo se è configurato l'accesso con account Google.</li>
        </ul>

        <h3>Intelligenza artificiale</h3>
        <p>L'app prova i servizi in questo ordine e passa al successivo se uno non è configurato o non risponde. La richiesta può quindi arrivare a più di un servizio. Ogni servizio si può escludere da questa sequenza in Impostazioni → AI. L'aggiornamento dell'elenco dei codici ATECO, avviato a mano, usa invece Gemini se la sua chiave è configurata, anche se è escluso.</p>
        <ol>
          <li v-for="p in providerAi()" :key="p.id"><strong>{{ p.nome }}</strong>: i dati vanno a {{ p.destinatario }}.</li>
        </ol>
        <p v-if="capacita.aiCli">I programmi a riga di comando vengono usati se sono già installati e hanno l'accesso eseguito, anche senza altre impostazioni nell'app. Mentre sono in esecuzione, la richiesta è visibile nell'elenco dei processi del computer. Agiscono con i permessi dell'utente: l'app li avvia in una cartella vuota, ma non può impedire loro di leggere altri file.</p>
        <p>Google, GitHub, Anthropic e Groq possono trattare i dati anche fuori dall'Unione europea, per esempio negli Stati Uniti: valgono le condizioni e le garanzie di ciascuno.</p>
        <p>Con il consenso (una volta, oppure permanente) vengono inviati:</p>
        <ul>
          <li><strong>Assistente AI</strong>: la domanda, gli ultimi 10 messaggi della conversazione e, quando servono, totali di fatturato e incassi, imposte stimate, scadenze, F24 con codici tributo e importi, bollo (importi da versare e già segnati come pagati, con la data), crediti, regole fiscali dell'anno ed elenco delle fatture con numero, data, importo, residuo, stato e <strong>nome del cliente</strong>.</li>
          <li><strong>Ordine dei crediti F24</strong>: codici tributo, anni, importi e date dei crediti e delle prossime scadenze.</li>
          <li><strong>File Bitcoin in formato non riconosciuto</strong>: i nomi delle colonne e le prime righe. Indirizzi, codici transazione ed etichette sono sostituiti da codici; date e importi restano leggibili.</li>
        </ul>
        <p>L'assistente non legge dall'archivio partita IVA, codice fiscale, indirizzi, email, PEC, codice destinatario, IBAN, password e chiavi. Quello che si scrive nella domanda viene inviato così com'è. Il consenso permanente si revoca in qualsiasi momento togliendo la spunta in Impostazioni → AI; quanto già inviato resta soggetto alle condizioni del fornitore.</p>
        <p>Senza richiesta di consenso vengono inviati:</p>
        <ul>
          <li><strong>CSV della banca</strong> con colonne mai viste: solo i nomi delle colonne (la prima riga del file), non i movimenti.</li>
          <li><strong>Spiegazioni, controllo delle fonti fiscali, ricerca delle proroghe ed elenco dei codici ATECO</strong> (alcuni automatici): testi di legge, regole fiscali e domande fisse, senza dati dell'archivio.</li>
        </ul>
        <p v-if="desktop()">Se si attiva il server MCP, il programma AI collegato può leggere gli stessi dati dell'assistente, nome dei clienti compreso.</p>

        <h3>Altri servizi contattati</h3>
        <ul>
          <li><strong>mempool.space</strong> e <strong>blockstream.info</strong>: indirizzi dei wallet o codici delle transazioni, per le funzioni Bitcoin.</li>
          <li><strong>cryptolabel.io</strong>, solo se attivato: gli indirizzi delle controparti.</li>
          <li><strong>CoinGecko, Binance, Kraken, Coinbase</strong>: data e ora di cui serve il prezzo del Bitcoin.</li>
          <li><strong>Banca d'Italia</strong>: valuta e data del cambio.</li>
          <li><strong>Agenzia delle Entrate, INPS, Normattiva, Gazzetta Ufficiale, FatturaPA</strong>: scaricamento di documenti e modelli ufficiali.</li>
          <li><strong>Dropbox, OneDrive o Google Drive</strong>, solo se si sceglie di tenere lì l'archivio.</li>
          <li v-if="desktop()"><strong>Repository del programma</strong> (GitHub per la versione pubblica): controllo e scaricamento degli aggiornamenti.</li>
          <template v-else>
            <li><strong>Apple</strong>: iCloud, se usato per l'archivio, e gli acquisti nell'app.</li>
            <li><strong>Server dell'autore dell'app</strong>: controllo della versione e scaricamento degli aggiornamenti, con una prova che l'app è originale (identificativo dell'app e attestazione di Apple), senza dati dell'archivio.</li>
            <li><strong>GitHub</strong>: scaricamento delle regole fiscali aggiornate.</li>
          </template>
        </ul>
      </div>
    </div>

    <div class="card">
      <div class="card-head"><h2>5. Conservazione e luogo dei dati</h2></div>
      <div class="card-body">
        <p v-if="!desktop()">I dati sono salvati in file nello spazio riservato all'app. Se si usa iCloud (la scelta predefinita) l'archivio si sincronizza con l'account iCloud dell'operatore; in alternativa resta solo sul dispositivo, oppure in Dropbox, OneDrive o Google Drive. È disponibile l'esportazione cifrata, il cui file resta nella disponibilità e responsabilità dell'operatore.</p>
        <p v-else>I dati sono salvati in file locali (per impostazione predefinita nella cartella <code>backend/data/</code>: configurazione, timesheet, fatture, ricevute SDI). L'operatore può scegliere un'altra cartella, anche sincronizzata con Dropbox, OneDrive o Google Drive. È disponibile il backup automatico o manuale con esportazione cifrata (Impostazioni → Backup), il cui file resta nella disponibilità e responsabilità dell'operatore.</p>
        <p>Le fatture elettroniche e i relativi dati fiscali devono essere conservati secondo gli obblighi di legge italiani in materia di conservazione a norma (tipicamente 10 anni); l'app fornisce supporto a questo obbligo tramite l'esportazione dei documenti ma la conservazione sostitutiva a norma, se richiesta, resta a carico di un servizio esterno scelto dall'operatore.</p>
      </div>
    </div>

    <div class="card">
      <div class="card-head"><h2>6. Sicurezza</h2></div>
      <div class="card-body">
        <p v-if="!desktop()">Le password della posta e le API key sono salvate nel portachiavi del dispositivo e non vengono mai trasmesse a servizi diversi da quelli strettamente necessari alla funzione che le utilizza. Essendo un'app locale, la sicurezza dei dati dipende anche dalla protezione del dispositivo su cui è installata (codice di sblocco, cifratura, aggiornamenti di sistema).</p>
        <p v-else>L'accesso all'app è protetto da autenticazione Google OAuth riservata agli indirizzi email autorizzati (se configurata). La password PEC e le API key sono salvate nel portachiavi del sistema operativo e non vengono mai trasmesse a servizi diversi da quelli strettamente necessari alla funzione che le utilizza. Essendo un'applicazione locale, la sicurezza dei dati dipende anche dalla protezione fisica/logica della macchina su cui è installata (es. cifratura disco, aggiornamenti di sistema, accesso utente).</p>
      </div>
    </div>

    <div class="card">
      <div class="card-head"><h2>7. Diritti dell'interessato</h2></div>
      <div class="card-body">
        <p>Poiché i dati dei clienti (soggetti diversi dal titolare) sono trattati per l'esecuzione di un contratto/adempimento fiscale (emissione fattura), l'interessato può in ogni momento richiedere al titolare — con i consueti mezzi di contatto già in essere con il proprio consulente/fornitore — accesso, rettifica o informazioni sui propri dati conservati in questa applicazione, ai sensi degli artt. 15-22 del Regolamento (UE) 2016/679 (GDPR). Trattandosi di dati necessari all'adempimento di obblighi fiscali, la cancellazione non è possibile prima della scadenza dei termini di conservazione previsti dalla legge.</p>
      </div>
    </div>

    <div class="card">
      <div class="card-head"><h2>8. Disclaimer</h2></div>
      <div class="card-body">
        <p>Questa informativa descrive il funzionamento del software così com'è, a scopo di trasparenza verso l'operatore e i suoi clienti. Non costituisce consulenza legale: l'operatore, in qualità di titolare del trattamento, resta l'unico responsabile della conformità al GDPR e alla normativa fiscale italiana applicabile alla propria attività, e dovrebbe far verificare la propria informativa privacy completa (es. verso i clienti) da un professionista competente in materia. Vedi anche i Termini d'uso (sezione 9).</p>
      </div>
    </div>

    <div v-if="termini" class="card">
      <div class="card-head"><h2>9. Termini d'uso</h2></div>
      <div class="card-body">
        <p v-for="(p, i) in termini.testo.split('\n\n')" :key="i">{{ p }}</p>
        <p class="note-legal">Versione {{ termini.versione }} · {{ termini.accettatoIl ? `accettati il ${new Date(termini.accettatoIl).toLocaleDateString('it-IT')}` : 'non ancora accettati' }}</p>
      </div>
    </div>
  </div>
</template>

<style scoped>
.card-body h3 { font-size: var(--font-size-base); margin: calc(var(--gap-lg) + var(--gap-xs)) 0 var(--gap-xsm); }
.tbl-privacy { width: 100%; border-collapse: collapse; font-size: .88rem; }
.tbl-privacy th, .tbl-privacy td { text-align: left; padding: 8px 10px; border-bottom: 1px solid var(--line); vertical-align: top; }
.tbl-privacy th { color: var(--ink-soft); font-weight: 600; }
</style>

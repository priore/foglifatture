// Gestione configurazione: anagrafica fornitore, clienti, tariffa oraria, dati PEC/SDI.
// Un unico file config.json salvato nella root dei dati.
import { randomUUID } from 'node:crypto';
import { rename, readdir, mkdir, rm, readFile, writeFile, stat } from 'node:fs/promises';
import path from 'node:path';
import keytar from 'keytar';
import { ibanValido } from '../lib/iban.js';
import { parseEmails } from '../lib/email.js';
import { VERSIONE_TERMINI } from '../lib/termini.js';
import { readJson, writeJson, DATA_DIR, setDataDir, leggiConRiprova } from '../lib/jsonStore.js';
import { relativizzaPercorsoSdi, risolviPercorsoSdi } from '../lib/percorsoSdi.js';
import { percorsoCambiato } from '../lib/cloudHook.js';
import { VERSIONE_CONSENSO_AI } from '../lib/informativaAi.js';

const CONFIG_FILE = 'config.json';

// Password sensibili (pec.passwordMittente, backup.password) non vengono mai scritte in
// config.json: risiedono nel Keychain OS (keytar) e vengono iniettate in memoria da
// getConfig(). Il service, non conta account: un solo utente per installazione.
const KEYTAR_SERVICE = 'Timesheet-Fatturazione';
const KEYTAR_ACCOUNT_PEC = 'pec.passwordMittente';
const KEYTAR_ACCOUNT_BACKUP = 'backup.password';
// Placeholder restituito al frontend al posto della password reale quando una password è
// già salvata nel Keychain: il campo GET non deve mai esporre il segreto in chiaro via HTTP.
const PASSWORD_PLACEHOLDER = '••••••••';

const DEFAULT_CONFIG = {
  fornitore: {
    denominazione: '',
    indirizzo: '',
    numeroCivico: '',
    cap: '',
    comune: '',
    provincia: '',
    partitaIva: '',
    codiceFiscale: '',
    regimeFiscale: 'RF19',
    logoDataUrl: '', // logo mostrato nella stampa PDF della Fattura Pro-Forma
    iscrittoVies: false, // iscrizione al VIES: necessaria per fatturare a aziende UE con inversione contabile
  },
  // Elenco clienti (supporto multi-cliente concorrente): ogni cliente ha un id stabile
  // e la propria tariffa oraria. "attivo:false" è cancellazione logica (nascosto dai
  // selettori UI, ma resta risolvibile per fatture/timesheet storici già emessi).
  clienti: [],
  fatturazione: {
    sogliaBolloVirtuale: 77.47,
    importoBollo: 2.00,
    // Dati di pagamento in fattura (DatiPagamento XML). Senza IBAN il blocco non viene scritto.
    iban: '',
    intestatario: '',
    istitutoFinanziario: '',
    modalitaDefault: 'MP05', // MP05 bonifico, MP19 addebito SEPA, MP08 carta, MP01 contanti, MP02 assegno
    giorniScadenzaDefault: 30,
  },
  pec: {
    smtpHost: '',
    smtpPort: 465,
    smtpSecure: true,
    casellaMittente: '',
    passwordMittente: '',
    destinatarioSdi: 'sdi01@pec.fatturapa.it',
    // Stessa casella PEC, lato ricezione: usata per il polling automatico delle
    // ricevute/notifiche SDI (RC, NS, MC, NE, EC, DT) e della fattura firmata.
    imapHost: '',
    imapPort: 993,
    imapSecure: true,
  },
  sdi: {
    // Cartella locale in cui salvare XML/ricevute scaricate dalla PEC (es. una
    // cartella dentro Dropbox sincronizzata da Finder, per averle sempre a portata).
    percorsoArchivio: '',
    intervalloPollingMinuti: 15,
    pollingAbilitato: true, // flag on/off del controllo automatico ricevute SDI via IMAP
  },
  backup: {
    // Backup automatico cifrato di backend/data/. La password è salvata in chiaro qui
    // (stesso livello di sicurezza già accettato per pec.passwordMittente) perché
    // serve al processo per cifrare senza intervento utente ad ogni giro.
    abilitato: false,
    percorsoDestinazione: '',
    intervalloOreMinuti: 1440, // default: una volta al giorno
    password: '',
  },
  reminder: {
    // Promemoria: avvisa solo l'ultimo giorno lavorativo del mese (non ogni giorno) se
    // ci sono giorni feriali senza ore registrate né stato di assenza.
    abilitato: false,
    ultimaNotifica: '', // "YYYY-MM-DD" dell'ultimo avviso inviato, evita doppi avvisi nello stesso giorno
  },
  forfettario: {
    sogliaAnnua: 85000, // tetto di fatturato annuo del regime forfettario
    codiceAteco: '', // codice da backend/src/data/atecoSettori.json (es. "62.01.00")
    settoreAteco: '', // nome del settore/sub-settore associato al codice selezionato
    coefficenteRedditivita: 0, // % di redditività del settore selezionato (0-100)
    dataInizioAttivita: '', // "YYYY-MM-DD": aliquota 5% nei primi 5 anni di attività, poi 15%
    altreAttivitaCoefficienteDiverso: false, // T7: l'utente dichiara altre attività con coefficiente diverso; l'app calcola con un solo coefficiente e mostra un avviso
    requisitiAliquotaRidotta: false, // L. 190/2014 c. 65: nessuna attività nei 3 anni precedenti, attività non in prosecuzione di lavoro dipendente
    soggettoIsa: true, // DPR 435/2001 art. 17 c. 3: acconti 50/50 se soggetto ISA, 40/60 altrimenti
    limitePersonale: 0, // soglia personale di sicurezza (€); 0 = disabilitato (FP-028)
    codiceSedeInps: '', // 4 cifre, da backend/src/data/sediInps.json: va nella sezione INPS dell'F24 (J.1)
    rivalsaInps: false, // L. 662/96 c. 212: rivalsa INPS 4% addebitata al cliente (opt-in, default off)
    gestionePrevidenziale: '', // '' = non configurata | 'gestioneSeparata' | 'altra' (FP-015)
    altraCoperturaPrevidenziale: false, // true ⇒ aliquota GS ridotta (pensionati/altra previdenza obbligatoria)
    rateSaldo: 1, // numero di rate per saldo + I acconto (1 = unica soluzione; max dipende da data scadenza) (FP-015 Step 7)
  },
  dati: {
    // Override di backend/data/, es. una cartella sincronizzata (Dropbox/iCloud/OneDrive)
    // per avere timesheet e fatture su più macchine. Vuoto = default (data/ nel progetto).
    percorso: '',
  },
  ai: {
    // G-AI C.9: autorizza l'invio all'AI di dati fiscali personali (importi, codici tributo). Default off.
    autorizzaDatiFiscali: false,
    // Versione del testo di consenso accettato: senza quella corrente il flag non vale (lib/informativaAi.js).
    versioneConsenso: '',
  },
  mcp: {
    // FP-035: server MCP in sola lettura. Il toggle vale come consenso esplicito all'invio di
    // aggregati fiscali al client AI; il token protegge l'accesso HTTP (stdio non lo usa).
    abilitato: false,
    token: '',
  },
  notifiche: {
    abilitate: true, // toggle globale notifiche desktop macOS (OS.0, FP-022 piano sez. G)
  },
  // Indirizzi BTC dell'operatore proposti come destinazione incasso.
  // Un indirizzo è pubblico ma collegato all'identità fiscale: resta solo in config.json (gitignored).
  walletBtc: [],
  // true dopo la prima configurazione guidata (conclusa o rimandata): non si ripropone. Opzionale: le configurazioni esistenti ne restano prive.
  primaConfigurazioneChiusa: false,
  // Indirizzi di controparte etichettati dall'operatore: [{ indirizzo, etichetta, categoria: 'exchange'|'mio-wallet'|'persona' }].
  // Servono a suggerire il tipo (acquisto, ricevuto, trasferimento…) nelle proposte di import BTC. Facoltativo.
  indirizziNoti: [],
  // Import automatico transazioni BTC (FP-014). Disabilitato di default.
  importBtc: {
    abilitato: false,
    intervalloMinuti: 30,
    confermeMinime: 3,
    urlPrimario: 'https://mempool.space/api',
    urlFallback: 'https://blockstream.info/api',
    avvisoPrivacyAccettato: false,
    // Opt-in separato: invia a cryptolabel.io le controparti delle nuove transazioni per riconoscere gli exchange.
    etichetteEsterneAbilitate: false,
    etichetteEsterneAvviso: false,
  },
  metodoPlusvalenze: 'lifo', // unico metodo supportato (Circ. AdE 30/E §3.2.1)
};

// Fonde una sezione salvata con i suoi default: se in futuro aggiungiamo un nuovo campo
// a una sezione (es. sdi.pollingAbilitato), i config.json già salvati su disco lo ricevono
// comunque invece di perderlo per via di uno spread shallow che sovrascrive l'intera sezione.
function fondiSezione(default_, salvata) {
  return { ...default_, ...(salvata ?? {}) };
}

const CLIENTE_VUOTO = {
  id: '',
  attivo: true,
  denominazione: '',
  indirizzo: '',
  cap: '',
  comune: '',
  provincia: '',
  partitaIva: '',
  codiceDestinatarioSdi: '',
  logoDataUrl: '',
  tariffaOraria: 0,
  email: '',         // una o più email separate da virgola per l'invio del timesheet (e della fattura se emailFattura è vuota)
  emailFattura: '',  // una o più email separate da virgola per l'invio della fattura; se vuoto usa email
  figura: '', // campo header PDF timesheet
  gestione: 'timesheet', // 'timesheet' = timesheet + fatture (calcolate o libere); 'fatture' = solo fatture a importo libero
  modalitaPagamento: '', // vuoto = fatturazione.modalitaDefault
  giorniScadenza: null, // null = fatturazione.giorniScadenzaDefault
  commessa: '', // campo header PDF timesheet
  clientePdf: '', // campo header PDF timesheet (etichetta "Cliente", distinta da denominazione)
  progetto: '', // campo header PDF timesheet
  templateFatturaId: null, // null = usa il template fallback fattura-default
  templateTimesheetId: null, // null = usa il template fallback timesheet-default
  rivalsaInps: null, // null = eredita da forfettario.rivalsaInps; true/false = override per questo cliente
  paese: 'IT',       // codice ISO 3166-1 alpha-2 del paese del cliente (IT = italiano)
  tipo: 'azienda',   // 'azienda' o 'privato': determina il trattamento IVA per i clienti esteri
  servizi7Septies: false, // true = le prestazioni rientrano nell'art. 7-septies DPR 633/72 (consulenza, elaborazione dati, ecc.)
  pagamentoBtc: false, // se true, aggiunge la Causale di ammissione pagamento BTC in fattura (F3)
  causaleBtc: "Pagamento ammesso anche in Bitcoin (datio in solutum, art. 1197 c.c.) al controvalore dell'importo in EUR, cambio concordato alla data/ora di invio.", // testo configurabile: il criterio di cambio va concordato col cliente
};

// Elenco clienti salvato: fonde ogni cliente coi campi di default (stesso motivo di
// fondiSezione, per campo nuovo aggiunto in futuro), garantendo sempre id e attivo.
// Se l'elenco è vuoto, sintetizza un cliente dal vecchio formato a cliente singolo
// (config.cliente + config.fatturazione.tariffaOraria) se presente su disco — pura
// normalizzazione in lettura, non riscrive il file finché non arriva un saveConfig.
function fondiClienti(salvati, vecchioClienteSingolo, vecchiaTariffaOraria) {
  if (Array.isArray(salvati) && salvati.length > 0) {
    return salvati.map((c) => ({ ...CLIENTE_VUOTO, ...c, id: c.id || randomUUID() }));
  }
  if (vecchioClienteSingolo?.denominazione || vecchioClienteSingolo?.partitaIva) {
    return [{
      ...CLIENTE_VUOTO,
      ...vecchioClienteSingolo,
      id: randomUUID(),
      tariffaOraria: vecchiaTariffaOraria ?? 0,
    }];
  }
  return [{ ...CLIENTE_VUOTO, id: randomUUID() }];
}

// Uso interno (pecService, sdiRicevuteService, backupService): password reali iniettate
// dal Keychain OS, mai lette da config.json (che le tiene sempre vuote per retrocompatibilità
// e migrazione automatica di installazioni precedenti a questa modifica).
export async function getConfig() {
  const config = await readJson(CONFIG_FILE, null);
  const base = config
    ? {
      ...DEFAULT_CONFIG,
      ...config,
      fornitore: fondiSezione(DEFAULT_CONFIG.fornitore, config.fornitore),
      clienti: fondiClienti(config.clienti, config.cliente, config.fatturazione?.tariffaOraria),
      fatturazione: fondiSezione(DEFAULT_CONFIG.fatturazione, config.fatturazione),
      pec: fondiSezione(DEFAULT_CONFIG.pec, config.pec),
      sdi: fondiSezione(DEFAULT_CONFIG.sdi, config.sdi),
      backup: fondiSezione(DEFAULT_CONFIG.backup, config.backup),
      reminder: fondiSezione(DEFAULT_CONFIG.reminder, config.reminder),
      forfettario: fondiSezione(DEFAULT_CONFIG.forfettario, config.forfettario),
      dati: fondiSezione(DEFAULT_CONFIG.dati, config.dati),
      notifiche: fondiSezione(DEFAULT_CONFIG.notifiche, config.notifiche),
      ai: fondiSezione(DEFAULT_CONFIG.ai, config.ai),
      mcp: fondiSezione(DEFAULT_CONFIG.mcp, config.mcp),
      importBtc: fondiSezione(DEFAULT_CONFIG.importBtc, config.importBtc),
      indirizziNoti: config.indirizziNoti ?? [],
    }
    : { ...DEFAULT_CONFIG, clienti: fondiClienti([]) };

  // Migrazione automatica: se una password è ancora in chiaro in config.json (installazione
  // precedente a keytar), spostala nel Keychain al primo avvio e ripulisci il file su disco.
  if (base.pec.passwordMittente) {
    await keytar.setPassword(KEYTAR_SERVICE, KEYTAR_ACCOUNT_PEC, base.pec.passwordMittente);
    await writeJson(CONFIG_FILE, { ...(config ?? base), pec: { ...base.pec, passwordMittente: '' } });
  }
  if (base.backup.password) {
    await keytar.setPassword(KEYTAR_SERVICE, KEYTAR_ACCOUNT_BACKUP, base.backup.password);
    await writeJson(CONFIG_FILE, { ...(config ?? base), backup: { ...base.backup, password: '' } });
  }

  // Migrazione silenziosa: un percorso SDI assoluto dentro la cartella dati diventa relativo, così l'archivio
  // si legge anche dagli altri dispositivi.
  const sdiRelativo = relativizzaPercorsoSdi(base.sdi.percorsoArchivio, DATA_DIR);
  if (config && sdiRelativo !== base.sdi.percorsoArchivio) {
    await writeJson(CONFIG_FILE, { ...config, sdi: { ...base.sdi, percorsoArchivio: sdiRelativo } });
  }

  const [passwordMittente, backupPassword] = await Promise.all([
    keytar.getPassword(KEYTAR_SERVICE, KEYTAR_ACCOUNT_PEC),
    keytar.getPassword(KEYTAR_SERVICE, KEYTAR_ACCOUNT_BACKUP),
  ]);

  return {
    ...base,
    // `globalThis.__percorsoSdiPredefinito` lo imposta solo il core embedded.
    sdi: { ...base.sdi, percorsoArchivio: risolviPercorsoSdi(sdiRelativo, DATA_DIR, globalThis.__percorsoSdiPredefinito, globalThis.__cartelleAutorizzate) },
    pec: { ...base.pec, passwordMittente: passwordMittente || '' },
    backup: { ...base.backup, password: backupPassword || '' },
  };
}

// Uso da GET /api/config (frontend): le password reali non vengono mai esposte via HTTP,
// solo un placeholder se una password è già salvata nel Keychain, o stringa vuota altrimenti.
export async function getConfigSicura() {
  const config = await getConfig();
  return {
    ...config,
    pec: { ...config.pec, passwordMittente: config.pec.passwordMittente ? PASSWORD_PLACEHOLDER : '' },
    backup: { ...config.backup, password: config.backup.password ? PASSWORD_PLACEHOLDER : '' },
    // Il token MCP passa solo da /api/mcp/stato, mai dal config generico.
    mcp: { abilitato: config.mcp.abilitato },
  };
}

// Stesse regole del frontend (useValidazioneFiscale.js): validazione formale, non di
// congruità. Riga di difesa server-side indipendente dal client, non duplicazione superflua.
const REGEX_PIVA = /^\d{11}$/;
const REGEX_CF_PERSONA_FISICA = /^[A-Za-z]{6}\d{2}[A-Za-z]\d{2}[A-Za-z]\d{3}[A-Za-z]$/;
const REGEX_CODICE_SDI = /^[A-Za-z0-9]{6,7}$/; // 6 = ufficio PA: salvabile, l'XML resta bloccato
const REGEX_EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

function campoValido(valore, regex) {
  const v = String(valore || '').trim();
  return v === '' || regex.test(v);
}

export function validaConfig(partialConfig) {
  const errori = [];
  const piva = (sezione, dati, estero = false) => {
    if (dati?.partitaIva === undefined) return;
    // Cliente estero: identificativo fiscale alfanumerico fino a 28 caratteri (come nel controllo FatturaPA), non undici cifre.
    if (estero) {
      if (!campoValido(dati.partitaIva, /^[0-9A-Za-z]{1,28}$/)) errori.push(`${sezione}: identificativo fiscale estero di soli lettere e numeri, fino a 28 caratteri`);
    } else if (!campoValido(dati.partitaIva, REGEX_PIVA)) {
      errori.push(`${sezione}: Partita IVA deve essere di 11 cifre numeriche`);
    }
  };
  piva('fornitore', partialConfig.fornitore);
  if (partialConfig.fornitore?.codiceFiscale !== undefined) {
    const cf = partialConfig.fornitore.codiceFiscale;
    if (!campoValido(cf, REGEX_CF_PERSONA_FISICA) && !campoValido(cf, REGEX_PIVA)) {
      errori.push('fornitore: Codice Fiscale non valido (16 caratteri, o Partita IVA per società)');
    }
  }
  if (Array.isArray(partialConfig.clienti)) {
    const idVisti = new Set();
    partialConfig.clienti.forEach((c, i) => {
      const etichetta = c.denominazione || `#${i + 1}`;
      piva(`cliente[${etichetta}]`, c, (c.paese || 'IT').toUpperCase() !== 'IT');
      if (c.codiceDestinatarioSdi !== undefined
        && !campoValido(c.codiceDestinatarioSdi, REGEX_CODICE_SDI)) {
        errori.push(`cliente[${etichetta}]: Codice destinatario SDI deve essere di 6 o 7 caratteri alfanumerici`);
      }
      if (!c.id || idVisti.has(c.id)) {
        errori.push(`cliente[${etichetta}]: ogni cliente deve avere un id univoco`);
      }
      idVisti.add(c.id);
      for (const campo of ['email', 'emailFattura']) {
        if (c[campo] !== undefined && String(c[campo]).trim()) {
          const nonValide = String(c[campo]).split(',').map(e => e.trim()).filter(e => e && !REGEX_EMAIL.test(e));
          if (nonValide.length) {
            errori.push(`cliente[${etichetta}]: ${campo} non valida: ${nonValide.join(', ')}`);
          }
        }
      }
    });
  }
  const iban = partialConfig.fatturazione?.iban;
  if (iban && String(iban).trim() && !ibanValido(iban)) {
    errori.push('fatturazione: IBAN non valido (controllare cifre di controllo)');
  }
  if (partialConfig.pec?.casellaMittente !== undefined
    && !campoValido(partialConfig.pec.casellaMittente, REGEX_EMAIL)) {
    errori.push('pec: Casella PEC mittente non è un indirizzo email valido');
  }
  const gp = partialConfig.forfettario?.gestionePrevidenziale;
  if (gp !== undefined && !['', 'gestioneSeparata', 'altra'].includes(gp)) {
    errori.push('forfettario: gestionePrevidenziale deve essere \'\', \'gestioneSeparata\' o \'altra\'');
  }
  const sede = partialConfig.forfettario?.codiceSedeInps;
  if (sede !== undefined && !campoValido(sede, /^\d{4}$/)) {
    errori.push('forfettario: codice sede INPS deve essere di 4 cifre');
  }
  return errori;
}

// Interpreta il valore password arrivato dal frontend: placeholder o undefined → non toccare
// (utente non ha modificato il campo), stringa vuota → utente ha cancellato la password,
// altro valore → nuova password da salvare nel Keychain.
async function applicaPassword(account, valoreInArrivo, valoreAttuale) {
  if (valoreInArrivo === undefined || valoreInArrivo === PASSWORD_PLACEHOLDER) {
    return valoreAttuale;
  }
  if (valoreInArrivo === '') {
    await keytar.deletePassword(KEYTAR_SERVICE, account);
    return '';
  }
  await keytar.setPassword(KEYTAR_SERVICE, account, valoreInArrivo);
  return valoreInArrivo;
}

// Valida le chiavi cripto in arrivo da Impostazioni; lancia Error con messaggio utente.
export function validaConfigCripto({ importBtc, metodoPlusvalenze }) {
  if (metodoPlusvalenze !== undefined && metodoPlusvalenze !== 'lifo') {
    throw new Error("Metodo plusvalenze non supportato: solo 'lifo'");
  }
  if (!importBtc) return;
  const { confermeMinime, intervalloMinuti, urlPrimario, urlFallback } = importBtc;
  if (confermeMinime !== undefined && !(Number.isInteger(confermeMinime) && confermeMinime >= 1)) {
    throw new Error('Conferme minime: intero >= 1');
  }
  if (intervalloMinuti !== undefined && !(Number.isInteger(intervalloMinuti) && intervalloMinuti >= 1)) {
    throw new Error('Intervallo di controllo: intero >= 1 minuto');
  }
  for (const url of [urlPrimario, urlFallback]) {
    if (url === undefined) continue;
    try {
      if (!['http:', 'https:'].includes(new URL(url).protocol)) throw new Error();
    } catch {
      throw new Error(`URL provider BTC non valido: ${url}`);
    }
  }
}

// Il consenso cambia solo col suo gesto (casella o «Sì, sempre»: salvano il solo flag), che registra la versione del testo.
// Il salvataggio dell'intera configurazione può portare una copia vecchia: non lo tocca.
function consensoDaSalvare(patch) {
  const { autorizzaDatiFiscali, versioneConsenso, ...altro } = patch.ai ?? {};
  if (Object.keys(patch).join() !== 'ai' || Object.keys(patch.ai ?? {}).join() !== 'autorizzaDatiFiscali') return altro;
  return { autorizzaDatiFiscali, versioneConsenso: autorizzaDatiFiscali === true ? VERSIONE_CONSENSO_AI : '' };
}

export async function saveConfig(partialConfig) {
  validaConfigCripto(partialConfig);
  const current = await getConfig();
  // clienti[] arriva intero dal frontend (che tiene l'intero elenco in memoria prima di
  // salvare) — non serve merge shallow per-campo come le altre sezioni oggetto; basta
  // garantire che ogni cliente abbia un id anche se il chiamante ne ha aggiunto uno senza.
  const clienti = (partialConfig.clienti ?? current.clienti)
    .map((c) => ({ ...c, id: c.id || randomUUID() }));

  const passwordMittente = await applicaPassword(
    KEYTAR_ACCOUNT_PEC, partialConfig.pec?.passwordMittente, current.pec.passwordMittente,
  );
  const backupPassword = await applicaPassword(
    KEYTAR_ACCOUNT_BACKUP, partialConfig.backup?.password, current.backup.password,
  );

  const next = {
    ...current,
    ...partialConfig,
    fornitore: fondiSezione(current.fornitore, partialConfig.fornitore),
    clienti,
    fatturazione: fondiSezione(current.fatturazione, partialConfig.fatturazione),
    pec: { ...fondiSezione(current.pec, partialConfig.pec), passwordMittente: '' },
    sdi: fondiSezione(current.sdi, partialConfig.sdi),
    backup: { ...fondiSezione(current.backup, partialConfig.backup), password: '' },
    reminder: fondiSezione(current.reminder, partialConfig.reminder),
    forfettario: fondiSezione(current.forfettario, partialConfig.forfettario),
    ai: fondiSezione(current.ai, consensoDaSalvare(partialConfig)),
    importBtc: fondiSezione(current.importBtc, partialConfig.importBtc),
    // mcp non passa dal salvataggio generico: solo salvaMcp() (toggle e token).
    mcp: current.mcp,
    // termini passa solo da accettaTermini(): l'accettazione non si falsifica via PUT generico.
    termini: current.termini,
    // dati.percorso non passa mai da qui: cambiarlo senza spostare i file lascerebbe
    // config.json a mentire sul percorso reale. Va solo tramite spostaPercorsoDati().
    dati: current.dati,
    // Solo un booleano vero vale come «chiusa»: un valore di altro tipo non la accende; se non è nominato resta com'è.
    primaConfigurazioneChiusa: partialConfig.primaConfigurazioneChiusa === undefined ? current.primaConfigurazioneChiusa === true : partialConfig.primaConfigurazioneChiusa === true,
  };
  // Su disco (config.json) le due password restano sempre vuote: risiedono solo nel Keychain.
  // Percorso archivio non cambiato dall'utente (arriva uguale a quello risolto da getConfig): si conserva il valore
  // già salvato, altrimenti il predefinito sostituito nell'ambiente embedded sovrascriverebbe la scelta fatta altrove.
  const sdiSalvato = (await readJson(CONFIG_FILE, null))?.sdi?.percorsoArchivio;
  const sdiInvariato = next.sdi.percorsoArchivio === current.sdi.percorsoArchivio && sdiSalvato !== undefined;
  const percorsoSdiDaSalvare = sdiInvariato ? sdiSalvato : relativizzaPercorsoSdi(next.sdi.percorsoArchivio, DATA_DIR);
  await writeJson(CONFIG_FILE, { ...next, sdi: { ...next.sdi, percorsoArchivio: percorsoSdiDaSalvare } });
  return { ...next, pec: { ...next.pec, passwordMittente }, backup: { ...next.backup, password: backupPassword } };
}

// Persiste la sezione mcp (abilitazione e token) senza toccare il resto di config.json.
export async function salvaMcp(mcp) {
  const raw = await readJson(CONFIG_FILE, {});
  await writeJson(CONFIG_FILE, { ...raw, mcp });
}

// Registra l'accettazione dei termini d'uso (versione corrente + data) senza toccare il resto.
export async function accettaTermini() {
  const raw = await readJson(CONFIG_FILE, {});
  const termini = { versione: VERSIONE_TERMINI, accettatoIl: new Date().toISOString(), approvazioneSpecifica: true };
  await writeJson(CONFIG_FILE, { ...raw, termini });
  return termini;
}

// Il puntatore alla cartella dati è un dato del dispositivo e sta FUORI dalla cartella che
// punta: se stesse dentro config.json verrebbe spostato insieme ai dati e all'avvio successivo
// non sarebbe più raggiungibile. File locale non versionato (.gitignore).
function percorsoPuntatore() {
  return process.env.FOGLIFATTURE_PUNTATORE_DATI
    || path.join(import.meta.dirname, '..', '..', '.percorso-dati.json');
}

async function leggiPuntatore() {
  try {
    return JSON.parse(await readFile(percorsoPuntatore(), 'utf-8')).percorso || null;
  } catch (err) {
    if (err.code === 'ENOENT') return null;
    throw err;
  }
}

async function scriviPuntatore(percorso) {
  await writeFile(percorsoPuntatore(), JSON.stringify({ percorso }, null, 2), 'utf-8');
}

// Da chiamare una sola volta all'avvio, PRIMA di qualunque altra I/O (server.js, mcpStdio.js).
// 1. Puntatore locale. 2. Migrazione: installazioni precedenti, dove l'override stava in
// dati.percorso del config.json della cartella di default (anche creato a mano come rimedio).
// Se la cartella indicata non esiste (disco scollegato, cloud non montato) l'avvio si ferma:
// ripartire su una cartella di default vuota farebbe sembrare l'archivio perso e
// ricominciare la numerazione fatture da 1.
export async function applicaPercorsoDatiAllAvvio() {
  let percorso = await leggiPuntatore();
  const daMigrare = !percorso;
  if (daMigrare) percorso = (await readJson(CONFIG_FILE, null))?.dati?.percorso || null;
  if (!percorso) return;

  const esiste = await stat(percorso).then((s) => s.isDirectory(), () => false);
  if (!esiste) {
    throw new Error(`Cartella dati non trovata: ${percorso}. Collegala di nuovo oppure elimina backend/.percorso-dati.json per tornare alla cartella di default.`);
  }
  setDataDir(percorso);
  if (daMigrare) await scriviPuntatore(percorso);
}

// Apre un archivio già presente (per esempio creato da un altro dispositivo) senza spostare né
// copiare nulla: valido se la cartella contiene un config.json con il fornitore. I dati attuali
// restano dove sono, intatti. Mai una fusione.
// `copiaCloud`: la copia locale di un archivio cloud la crea l'app, e su un'installazione mai configurata non ha ancora
// il fornitore; il controllo vale per le cartelle indicate dall'utente.
export async function apriArchivioEsistente(percorso, { copiaCloud = false } = {}) {
  const percorsoAssoluto = path.resolve(percorso || '');
  if (percorsoAssoluto === DATA_DIR) throw new Error('Il percorso indicato è già quello attuale');
  const config = await leggiConRiprova(path.join(percorsoAssoluto, 'config.json')).then((b) => JSON.parse(b.toString('utf-8')), () => null);
  if (!config || (!copiaCloud && !config.fornitore)) {
    throw new Error('La cartella scelta non contiene un archivio valido (manca config.json con i dati del fornitore)');
  }
  await scriviPuntatore(percorsoAssoluto);
  setDataDir(percorsoAssoluto);
  await percorsoCambiato(percorsoAssoluto);
  return percorsoAssoluto;
}

// Cambia backend/data/ spostando fisicamente ogni file esistente nella nuova cartella
// (mai perdita dati: se la nuova cartella esiste già e non è vuota, si rifiuta). Usata da
// Impostazioni → Percorso dati, non tramite saveConfig (vedi commento su dati.percorso sopra).
export async function spostaPercorsoDati(nuovoPercorso) {
  const percorsoAssoluto = path.resolve(nuovoPercorso || '');
  if (!percorsoAssoluto) throw new Error('Percorso mancante');
  if (percorsoAssoluto === DATA_DIR) throw new Error('Il percorso indicato è già quello attuale');

  await mkdir(percorsoAssoluto, { recursive: true });
  const vociEsistenti = await readdir(percorsoAssoluto);
  // Cartella dati già esistente (es. spostata con la versione senza puntatore): si collega
  // senza muovere nulla. Nessuna perdita: la cartella attuale resta intatta.
  if (vociEsistenti.includes('config.json')) {
    await scriviPuntatore(percorsoAssoluto);
    setDataDir(percorsoAssoluto);
    await percorsoCambiato(percorsoAssoluto);
    return percorsoAssoluto;
  }
  if (vociEsistenti.length > 0) {
    throw new Error('La cartella scelta non è vuota: spostare/svuotare manualmente prima di riprovare');
  }

  const vecchioDir = DATA_DIR;
  const voci = await readdir(vecchioDir).catch((err) => {
    if (err.code === 'ENOENT') return [];
    throw err;
  });
  // rename() è atomico per voce quando sorgente/destinazione sono sullo stesso filesystem;
  // su filesystem diversi Node lo emula con copia+cancellazione automaticamente.
  for (const voce of voci) {
    await rename(path.join(vecchioDir, voce), path.join(percorsoAssoluto, voce));
  }

  // Puntatore scritto prima di rimuovere la cartella vecchia: da qui il riavvio ritrova i dati.
  await scriviPuntatore(percorsoAssoluto);
  setDataDir(percorsoAssoluto);
  const config = await readJson(CONFIG_FILE, null);
  await writeJson(CONFIG_FILE, { ...config, dati: { ...(config?.dati ?? {}), percorso: percorsoAssoluto } });

  // Cartella vecchia: a questo punto è vuota (tutto spostato con rename sopra).
  // recursive:true serve comunque a fs.rm per rimuovere una directory anche vuota.
  await rm(vecchioDir, { recursive: true }).catch(() => {});

  await percorsoCambiato(percorsoAssoluto);
  return percorsoAssoluto;
}

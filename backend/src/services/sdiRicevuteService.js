// Recupero automatico via IMAP delle ricevute/notifiche del Sistema di Interscambio (SDI)
// dalla stessa casella PEC usata per l'invio, con archiviazione locale e notifica desktop.
//
// IMPORTANTE: legge in sola lettura (nessun delete/move/flag) e tocca SOLO i messaggi
// il cui mittente è il dominio ufficiale SDI (@pec.fatturapa.it) — ogni altra email nella
// casella resta intoccata e non viene nemmeno scaricata nel dettaglio.
import { ImapFlow } from 'imapflow';
import { simpleParser } from 'mailparser';
import { mkdir, writeFile, readdir, stat } from 'node:fs/promises';
import path from 'node:path';
import { readJson, writeJson, leggiConRiprova } from '../lib/jsonStore.js';
import { sdiLogger } from '../lib/logger.js';
import { notifica, notificaConDedup, cancellaDedup } from '../lib/notifier.js';
import { messaggioPerCodice } from './scartoSuggerimenti.js';
import { generaNomeFileXml } from './fatturaPaXmlGenerator.js';
import { radiceXml, RADICE_RICEVUTA } from './importZipService.js';
import { listMesiFatturati, getInvoice, saveInvoice } from './invoiceService.js';
import { esitoNormalizzato } from '../lib/esitoSdi.js';

// Finestra massima di attesa risposta SDI dopo un invio: passato questo tempo dall'ultimo
// invio di una fattura, si considera l'esito "in ritardo" e non più motivo per continuare
// il polling automatico (resta comunque disponibile il ping manuale in Impostazioni).
const FINESTRA_ATTESA_RISPOSTA_MS = 72 * 60 * 60 * 1000;

const MITTENTE_SDI_DOMINIO = '@pec.fatturapa.it';

// OS.6: contatore errori IMAP consecutivi (in memoria, si azzera al riavvio).
let imapErroriConsecutivi = 0;
const SOGLIA_IMAP_ERRORI = 3;
const CHIAVE_DEDUP_IMAP = 'imap-errore';
// Message-ID delle email con fattura ricevuta già viste: se la stessa email torna non letta
// (riletta dall'operatore, ricaricata) non viene rielaborata. Finché K5 non archivia le fatture.
const FILE_FATTURE_RICEVUTE = 'fattureRicevutePec.json';

// Tipo di ricevuta riconosciuto dal prefisso standard del nome file XML allegato.
const PREFISSI_TIPO_RICEVUTA = {
  RC: 'Ricevuta di Consegna',
  NS: 'Notifica di Scarto',
  MC: 'Mancata Consegna',
  NE: 'Notifica Esito (accettazione/rifiuto committente)',
  EC: 'Notifica Esito Cedente',
  DT: 'Decorrenza Termini',
  AT: 'Attestazione di Trasmissione (mancato recapito)',
};

function riconosciTipo(nomeFile, contenutoXml = null) {
  // Prova prima il riconoscimento per nome file (metodo veloce)
  const prefisso = Object.keys(PREFISSI_TIPO_RICEVUTA).find(p => nomeFile.toUpperCase().includes(`_${p}_`));
  if (prefisso) {
    return { codice: prefisso, descrizione: PREFISSI_TIPO_RICEVUTA[prefisso] };
  }

  // Se il nome non contiene prefisso noto, fallback al parsing del contenuto XML
  if (contenutoXml) {
    const classificazione = classificaAllegatoXml(nomeFile, contenutoXml);
    if (classificazione.isValido && classificazione.tipo) {
      return { codice: classificazione.tipo, descrizione: PREFISSI_TIPO_RICEVUTA[classificazione.tipo] };
    }
  }

  return { codice: 'ALTRO', descrizione: 'Allegato SDI non classificato' };
}

// Sottocartelle di smistamento per esito, create automaticamente sotto la cartella archivio.
const SOTTOCARTELLE = {
  ACCETTATE: 'Accettate',
  RIFIUTATE: 'Rifiutate',
  MANCATA_CONSEGNA: 'MancataConsegna',
  NON_CLASSIFICATE: 'NonClassificate',
};

// Esito dichiarato dal committente dentro una Notifica Esito (NE): EC01 accettata, EC02 rifiutata.
function esitoNotificaEsito(contenutoXml) {
  const match = contenutoXml.toString('utf8').match(/<Esito>\s*(EC0[12])\s*<\/Esito>/i);
  return match?.[1]?.toUpperCase() === 'EC02' ? 'rifiutata' : 'accettata';
}

// E-AI.1: estrae il testo libero di <Descrizione> da una NE (Notifica Esito).
function estraiDescrizioneNE(contenutoXml) {
  const m = contenutoXml.toString('utf8').match(/<Descrizione>\s*([\s\S]+?)\s*<\/Descrizione>/i);
  return m?.[1]?.trim() || null;
}

// E-AI.1/2/3: chiama l'AI con un prompt dato, ma solo se autorizzaAiPec è true in config.
// Restituisce { testo } oppure null se AI non configurata o non autorizzata.
async function chiamaAISeAutorizzata(config, prompt) {
  if (!config?.sdi?.autorizzaAiPec) return null;
  try {
    const { chiamaAI } = await import('./aiRouterService.js');
    return await chiamaAI(prompt);
  } catch {
    return null;
  }
}

// Determina la sottocartella di destinazione in base al tipo di ricevuta/notifica e,
// solo per NE (che può contenere sia accettazione che rifiuto), al suo contenuto.
function risolviSottocartella(codiceTipo, contenutoXml) {
  switch (codiceTipo) {
    case 'RC': case 'DT': case 'EC':
      return SOTTOCARTELLE.ACCETTATE;
    case 'NS':
      return SOTTOCARTELLE.RIFIUTATE;
    case 'MC': case 'AT':
      return SOTTOCARTELLE.MANCATA_CONSEGNA;
    case 'NE':
      return esitoNotificaEsito(contenutoXml) === 'rifiutata' ? SOTTOCARTELLE.RIFIUTATE : SOTTOCARTELLE.ACCETTATE;
    default:
      return SOTTOCARTELLE.NON_CLASSIFICATE;
  }
}

// Anno della ricevuta: letto dalla data della fattura originale citata nell'XML (più
// affidabile della data di ricezione mail per associare l'archivio all'anno di competenza).
// Fallback sull'anno corrente se il tag non è presente/parsabile.
// Tag data noti nei tracciati di ricevuta/notifica SDI, in ordine di preferenza: la data
// dell'evento SDI stesso (ricezione/consegna/mancata consegna/esito) prima di quella della
// fattura originale che il documento referenzia, per evitare di ancorarsi al tag sbagliato.
const TAG_DATA_SDI = ['DataOraRicezione', 'DataOraConsegna', 'DataOraMancataConsegna', 'DataOra'];

function annoRicevuta(contenutoXml) {
  const testo = contenutoXml.toString('utf8');
  for (const tag of TAG_DATA_SDI) {
    const match = testo.match(new RegExp(`<${tag}>(\\d{4})-\\d{2}-\\d{2}`));
    if (match) return match[1];
  }
  const fallback = testo.match(/<Data>(\d{4})-\d{2}-\d{2}<\/Data>/);
  return fallback?.[1] ?? String(new Date().getFullYear());
}

// SDI include nel testo di <Descrizione>/<Suggerimento> nomi di tag XML citati
// letteralmente (es. "1.1.1.2 &lt;IdCodice&gt; non valido"): vanno decodificati una
// volta qui, altrimenti l'interpolazione Vue li ri-escapa mostrando "&lt;" a video.
function decodeEntitaXml(testo) {
  return testo?.replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&apos;/g, "'").replace(/&amp;/g, '&') ?? null;
}

// Classifica un allegato XML SDI per elemento radice (stessa mappa dell'import ZIP). Ignora il nome file.
// Ritorna { isValido, tipo, motivo }. isValido=true solo per ricevute SDI effettive.
export function classificaAllegatoXml(nomeFile, contenutoXml) {
  if (nomeFile === 'daticert.xml') return { isValido: false, tipo: null, motivo: 'metadato-trasporto' };
  const radice = radiceXml(contenutoXml);
  if (!radice) return { isValido: false, tipo: null, motivo: 'xml-malformato' };
  if (radice === 'MetadatiInvioFile') return { isValido: false, tipo: null, motivo: 'metadato-trasporto' };
  if (radice === 'FatturaElettronica') return { isValido: false, tipo: null, motivo: 'fattura-ricevuta' };
  if (RADICE_RICEVUTA[radice]) return { isValido: true, tipo: RADICE_RICEVUTA[radice], motivo: null };
  return { isValido: false, tipo: null, motivo: 'non-riconosciuto' };
}

// Estrae la lista errori dichiarati in una Notifica di Scarto (NS): ogni <Errore> ha
// codice/descrizione/suggerimento ufficiali SDI (es. 00300 "IdCodice non valido").
export function estraiErroriScarto(contenutoXml) {
  const testo = contenutoXml.toString('utf8');
  const blocchi = testo.match(/<Errore>[\s\S]*?<\/Errore>/g) || [];
  return blocchi.map((blocco) => {
    const codice = blocco.match(/<Codice>\s*([^<]+?)\s*<\/Codice>/)?.[1] ?? null;
    return {
      codice,
      descrizione: decodeEntitaXml(blocco.match(/<Descrizione>\s*([\s\S]+?)\s*<\/Descrizione>/)?.[1]),
      suggerimento: decodeEntitaXml(blocco.match(/<Suggerimento>\s*([\s\S]+?)\s*<\/Suggerimento>/)?.[1]),
      dettaglio: messaggioPerCodice(codice),
    };
  });
}

/**
 * Salva una ricevuta/notifica SDI in <archivio>/<anno>/<esito>/. Con sovrascrivi=false un file
 * già presente non viene toccato (import da ZIP: niente doppioni). codiceTipo opzionale: se
 * assente si deduce dal nome file (_RC_, _NS_…).
 * @returns {Promise<{ destinazione: string|null, tipo: {codice, descrizione}, giaPresente: boolean }>}
 */
export async function archiviaRicevuta(percorsoArchivio, nomeFile, contenuto, { codiceTipo, sovrascrivi = true } = {}) {
  const tipo = codiceTipo
    ? { codice: codiceTipo, descrizione: PREFISSI_TIPO_RICEVUTA[codiceTipo] }
    : riconosciTipo(nomeFile, contenuto);
  const cartella = path.join(percorsoArchivio, annoRicevuta(contenuto), risolviSottocartella(tipo.codice, contenuto));
  const destinazione = path.join(cartella, path.basename(nomeFile));
  if (!sovrascrivi) {
    try { await stat(destinazione); return { destinazione, tipo, giaPresente: true }; } catch { /* non esiste: si salva */ }
  }
  await mkdir(cartella, { recursive: true });
  await writeFile(destinazione, contenuto);
  return { destinazione, tipo, giaPresente: false };
}

function creaClientImap(pecConfig) {
  return new ImapFlow({
    host: pecConfig.imapHost,
    port: pecConfig.imapPort,
    secure: pecConfig.imapSecure,
    auth: { user: pecConfig.casellaMittente, pass: pecConfig.passwordMittente },
    logger: false,
  });
}

/**
 * Controlla la casella PEC per nuove email da SDI, scarica gli allegati XML,
 * li salva nella cartella archivio configurata e notifica l'utente.
 * @returns {Promise<{ nuove: number, errore?: string }>}
 */
export async function controllaRicevuteSdi(pecConfig, percorsoArchivio, config = null, { dal = null } = {}) {
  if (!pecConfig.imapHost || !pecConfig.casellaMittente || !pecConfig.passwordMittente) {
    const errore = 'Configurazione IMAP incompleta: compila i dati PEC in Impostazioni.';
    await sdiLogger.error(`Controllo ricevute bloccato: ${errore}`);
    return { nuove: 0, errore };
  }
  if (!percorsoArchivio) {
    const errore = 'Cartella archivio SDI non configurata.';
    await sdiLogger.error(`Controllo ricevute bloccato: ${errore}`);
    return { nuove: 0, errore };
  }

  const client = creaClientImap(pecConfig);
  let nuove = 0;
  try {
    await client.connect();
    const lock = await client.getMailboxLock('INBOX');
    try {
      const messaggiTrovati = await client.search(criteriRicercaSdi(dal), { uid: true });
      for (const uid of messaggiTrovati || []) {
        const { content } = await client.download(uid, undefined, { uid: true });
        if (!content) {
          await sdiLogger.error(`Email SDI senza contenuto scaricabile, ignorata (uid ${uid})`);
          continue;
        }
        const email = await simpleParser(content);
        const fattureViste = await readJson(FILE_FATTURE_RICEVUTE, {});
        if (email.messageId && fattureViste[email.messageId]) {
          await sdiLogger.debug(`Fattura ricevuta già vista, ignorata (${email.messageId})`);
          await client.messageFlagsAdd(uid, ['\\Seen'], { uid: true });
          continue;
        }
        await sdiLogger.info(`Email SDI ricevuta: ${email.subject}`, { da: email.from?.text });

        // Estrai allegati da email e da matrioske EML ricorsivamente.
        const estraiAllegati = async (attachments, profondita = 0) => {
          if (profondita > 10) return []; // ponytail: limite ricorsione matrioske maligne
          const risultati = [];
          for (const a of attachments || []) {
            if (!a.content) continue; // allegato vuoto: scarta
            const nomeBase = a.filename?.toLowerCase() ?? '';
            // Matrioska: email dentro email (anche senza estensione .eml, riconosciuta dal content-type).
            if (nomeBase.endsWith('.eml') || a.contentType === 'message/rfc822') {
              // EML: estrai allegati interni ricorsivamente
              try {
                const inner = await simpleParser(a.content);
                const innerAllegati = await estraiAllegati(inner.attachments, profondita + 1);
                risultati.push(...innerAllegati);
              } catch (err) {
                await sdiLogger.warn(`EML malformato ignorato: ${a.filename}`, { err: err.message });
              }
            } else {
              // Allegato diretto (XML, PDF, ecc): mantieni
              risultati.push(a);
            }
          }
          return risultati;
        };
        const tuttiGliAllegati = await estraiAllegati(email.attachments);
        const xmlAllegati = tuttiGliAllegati.filter(a => a.filename?.toLowerCase().endsWith('.xml'));
        if (tuttiGliAllegati.length > 0 && xmlAllegati.length === 0) {
          await sdiLogger.warn(`Email SDI senza XML tra gli allegati: ${tuttiGliAllegati.map(a => a.filename ?? a.contentType).join(', ')}`);
        }

        // E-AI.3: email SDI senza allegati XML — valuta rilevanza con AI.
        if (xmlAllegati.length === 0) {
          const corpo = email.text
            ?? (email.html ? email.html.replace(/<[^>]+>/g, ' ').slice(0, 2000) : '');
          await sdiLogger.info(`Email SDI senza allegati XML: ${email.subject}`, { da: email.from?.text });
          const aiRisposta = await chiamaAISeAutorizzata(config,
            `Sei un assistente per la fatturazione elettronica italiana. Hai ricevuto un'email dalla casella PEC dello SDI senza allegati XML. Valuta la rilevanza e rispondi in italiano con:\n1. Rilevanza: "ignorabile", "informativa" o "richiede attenzione".\n2. Sommario di una riga.\n\nOggetto: ${email.subject ?? '(vuoto)'}\nCorpo:\n${corpo.slice(0, 2000)}`);
          if (aiRisposta?.testo) {
            await sdiLogger.info(`E-AI.3 — valutazione AI email SDI: ${aiRisposta.testo}`);
            const rilevanza = /richiede attenzione/i.test(aiRisposta.testo) ? 'attenzione'
              : /informativ/i.test(aiRisposta.testo) ? 'informativa' : null;
            if (rilevanza) notifica('Email SDI non standard', aiRisposta.testo.slice(0, 200));
          }
        }

        // Fattura d'acquisto (.xml o .xml.p7m): non archiviata, si registra solo il Message-ID.
        let contieneFatturaRicevuta = tuttiGliAllegati.some(a => a.filename?.toLowerCase().endsWith('.xml.p7m'));

        for (const allegato of xmlAllegati) {
          const nomeFile = allegato.filename?.toLowerCase();
          if (!nomeFile?.endsWith('.xml')) continue;

          const classificazione = classificaAllegatoXml(nomeFile, allegato.content);
          if (!classificazione.isValido) {
            if (classificazione.motivo === 'fattura-ricevuta') {
              contieneFatturaRicevuta = true;
              await sdiLogger.debug(`Scartata fattura ricevuta: ${allegato.filename}`);
            } else if (classificazione.motivo === 'metadato-trasporto') {
              await sdiLogger.debug(`Scartato metadato trasporto: ${allegato.filename} (${classificazione.motivo})`);
            } else {
              await sdiLogger.warn(`Scartato allegato XML non riconosciuto: ${allegato.filename} (${classificazione.motivo})`);
              // E-AI.2: allegato XML non classificabile — chiedi all'AI cosa contiene.
              const xmlTesto = allegato.content.toString('utf8').slice(0, 4000);
              const aiRisposta = await chiamaAISeAutorizzata(config,
                `Sei un assistente per la fatturazione elettronica italiana. Analizza questo documento XML ricevuto via PEC dallo SDI (Sistema di Interscambio) e rispondi in italiano con:\n1. Tipo di documento riconosciuto.\n2. Se richiede un'azione da parte del mittente della fattura (sì/no e perché).\n3. Un sommario di massimo 2 righe.\n\nDocumento:\n${xmlTesto}`);
              if (aiRisposta?.testo) {
                await sdiLogger.info(`E-AI.2 — classificazione AI allegato ${allegato.filename}: ${aiRisposta.testo}`);
                notifica('Messaggio SDI non standard', aiRisposta.testo.slice(0, 200));
              }
            }
            continue;
          }

          // Recupero arretrati (`dal`): le ricevute già archiviate non si riscrivono e non si notificano.
          const { tipo, destinazione, giaPresente } = await archiviaRicevuta(percorsoArchivio, allegato.filename, allegato.content, { sovrascrivi: !dal });
          if (giaPresente) continue;
          nuove += 1;
          await sdiLogger.info(`Archiviato ${allegato.filename} (${tipo.descrizione})`, { destinazione });
          if (!dal) notifica('Ricevuta SDI', `${tipo.descrizione}: ${allegato.filename}`);

          // E-AI.1: NE con esito rifiuto (EC02) — interpreta la Descrizione libera del committente.
          if (tipo.codice === 'NE' && esitoNotificaEsito(allegato.content) === 'rifiutata') {
            const descrizione = estraiDescrizioneNE(allegato.content);
            if (descrizione) {
              const aiRisposta = await chiamaAISeAutorizzata(config,
                `Sei un assistente per la fatturazione elettronica italiana. Il committente ha rifiutato una fattura con il seguente motivo dichiarato:\n"${descrizione}"\nIn italiano, proponi in 2-3 righe l'azione correttiva più probabile (es. aggiungere dati di pagamento, correggere un numero d'ordine, ecc.). Sii conciso e pratico.`);
              if (aiRisposta?.testo) {
                await sdiLogger.info(`E-AI.1 — proposta AI su NE rifiutata ${allegato.filename}: ${aiRisposta.testo}`);
                notifica('Fattura rifiutata dal committente', aiRisposta.testo.slice(0, 200));
              }
            }
          }
        }
        if (contieneFatturaRicevuta && email.messageId) {
          fattureViste[email.messageId] = {
            oggetto: email.subject ?? null,
            allegati: tuttiGliAllegati.map(a => a.filename).filter(Boolean),
            data: new Date().toISOString(),
          };
          await writeJson(FILE_FATTURE_RICEVUTE, fattureViste);
        }
        // Segna come letta la sola email SDI appena processata (nessun'altra email toccata).
        await client.messageFlagsAdd(uid, ['\\Seen'], { uid: true });
      }
    } finally {
      lock.release();
    }
  } catch (err) {
    await sdiLogger.error('Errore durante il controllo ricevute SDI', { errore: err.message, stack: err.stack });
    // OS.6: notifica solo al 3° errore consecutivo, non ad ogni ciclo.
    imapErroriConsecutivi++;
    if (imapErroriConsecutivi >= SOGLIA_IMAP_ERRORI) {
      await notificaConDedup(CHIAVE_DEDUP_IMAP, 'Ricezione SDI interrotta', 'Login PEC fallito da 3 cicli — apri Impostazioni');
    }
    return { nuove, errore: err.message };
  } finally {
    await client.logout().catch(() => {});
  }

  // OS.6: ciclo completato senza errori — azzera il contatore e riabilita la notifica.
  if (imapErroriConsecutivi > 0) {
    imapErroriConsecutivi = 0;
    await cancellaDedup(CHIAVE_DEDUP_IMAP);
  }
  if (nuove > 0 && !dal) notifica('Ricevute SDI', `${nuove} nuovo/i documento/i archiviato/i`);
  if (config) await registraEsitiSdi(config).catch((err) => sdiLogger.warn('Registrazione esiti SDI non riuscita', { err: err.message }));
  return { nuove };
}

/**
 * Criteri IMAP: di norma solo i messaggi non letti dal dominio SDI ufficiale (non tocca il resto
 * della casella). Con `dal` anche i già letti da quella data: un altro dispositivo con la stessa
 * casella (es. il desktop) li ha già marcati come letti, ma qui la ricevuta manca.
 */
export function criteriRicercaSdi(dal = null) {
  return dal ? { from: MITTENTE_SDI_DOMINIO, since: dal } : { seen: false, from: MITTENTE_SDI_DOMINIO };
}

/**
 * Elenca le ricevute SDI già archiviate su disco per una specifica fattura,
 * riconoscendo il file dal nome standard IT<piva>_<progressivo>_<TIPO>.xml
 * (stesso prefisso del file XML fattura generato da generaNomeFileXml).
 * @returns {Promise<Array<{ nomeFile, tipo, descrizione, data }>>}
 */
export async function listaRicevutePerFattura(percorsoArchivio, prefissoNomeFile) {
  if (!percorsoArchivio || !prefissoNomeFile) return [];
  return listaRicevuteArchivio(percorsoArchivio, prefissoNomeFile);
}

// Tipi di ricevuta che equivalgono ad accettazione della fattura da parte dello SDI
// (RC/DT: accettata dal sistema; EC: esito accettato dal committente, già filtrato da
// risolviSottocartella/esitoNotificaEsito in fase di archiviazione; MC/AT: il file ha superato i
// controlli e lo SDI l'ha messo a disposizione del cliente, ma non è riuscito a recapitarlo: la
// fattura è emessa, `tipo` distingue il caso).
const TIPI_ACCETTAZIONE = new Set(['RC', 'DT', 'EC', 'MC', 'AT']);


/**
 * Stato SDI corrente di una fattura. Ha priorità l'esito scritto nell'ultimo invio
 * (`esitoSdi`, sincronizzato con la fattura: il primo dispositivo che riceve la ricevuta lo
 * registra); se manca, si determina dalla ricevuta più recente tra i tentativi di invio
 * (invoice.invii), letta dalle ricevute archiviate su questo dispositivo.
 * Una fattura mai inviata o senza ricevute ancora arrivate risulta 'in-attesa'.
 * @returns {Promise<{ stato: 'accettata'|'scartata'|'in-attesa', data: string|null }>}
 */
export async function statoSdiFattura(invoice, config) {
  // Fattura storica importata da XML FatturaPA: il documento esiste solo perché è già
  // stato realmente trasmesso e accettato, anche se qui invii[] è vuoto (l'invio non è
  // mai passato da questa app) — trattata sempre come accettata, mai rigenerabile.
  if (invoice?.importataDaStorico) return { stato: 'accettata', data: invoice.data ?? null };

  const invii = invoice?.invii ?? [];
  if (invii.length === 0) return { stato: 'in-attesa', data: null };
  // Un invio già accettato (anche non recapitato) vale per tutta la fattura: un reinvio successivo è scartato dallo SDI come duplicato.
  const accettato = invii.map((i) => esitoNormalizzato(i.esitoSdi)).find((e) => e?.stato === 'accettata');
  const registrato = accettato ?? esitoNormalizzato(invii.at(-1).esitoSdi);
  // Uno scarto registrato può essere un reinvio duplicato di una fattura accettata solo nei file locali: si controllano anche quelli.
  if (registrato?.stato && registrato.stato !== 'scartata') return { stato: registrato.stato, data: registrato.data ?? null };

  const perProgressivo = await Promise.all(invii.map(({ progressivoInvio }) => {
    const prefisso = generaNomeFileXml(config.fornitore, progressivoInvio).replace(/\.xml$/i, '');
    return listaRicevutePerFattura(config.sdi.percorsoArchivio, prefisso);
  }));
  const tutte = perProgressivo.flat().sort((a, b) => b.data.localeCompare(a.data));
  const ultima = tutte.find((r) => TIPI_ACCETTAZIONE.has(r.tipo)) ?? tutte.find((r) => r.tipo === 'NS');
  if (registrato?.stato && !TIPI_ACCETTAZIONE.has(ultima?.tipo)) return { stato: registrato.stato, data: registrato.data ?? null };
  if (!ultima) return { stato: 'in-attesa', data: null };
  return { stato: TIPI_ACCETTAZIONE.has(ultima.tipo) ? 'accettata' : 'scartata', data: ultima.data };
}

/**
 * Elenca tutte le ricevute SDI archiviate su disco, di qualunque fattura (usato dalla
 * pagina Cronologia). Stessa scansione di cartelle di listaRicevutePerFattura ma senza
 * filtro di prefisso.
 * @returns {Promise<Array<{ nomeFile, tipo, descrizione, data }>>}
 */
export async function listaTutteRicevute(percorsoArchivio) {
  if (!percorsoArchivio) return [];
  return listaRicevuteArchivio(percorsoArchivio, '');
}

/** Schede della Cronologia PEC: invii delle fatture salvate + ricevute archiviate su questo dispositivo. */
export async function cronologiaPec(config) {
  // Idempotente: riporta nelle fatture gli esiti delle ricevute presenti qui, così la vista e gli altri dispositivi concordano.
  await registraEsitiSdi(config).catch(() => {});
  const mesi = await listMesiFatturati();
  const fatture = await Promise.all(mesi.map((m) => getInvoice(m.anno, m.mese, m.clienteId)));
  const invii = fatture.flatMap((f, i) => (f?.invii ?? []).map((invio) => ({
    ...invio, anno: mesi[i].anno, mese: mesi[i].mese, clienteId: mesi[i].clienteId,
  }))).sort((a, b) => b.dataInvio.localeCompare(a.dataInvio));
  const ricevute = await listaTutteRicevute(config.sdi.percorsoArchivio);
  return raggruppaCronologia(invii, ricevute, config.fornitore);
}

const INTERVALLO_RECUPERO_MS = 60 * 60 * 1000;
let ultimoRecupero = 0;

/**
 * Fatture dati importati da un altro dispositivo hanno invii ma non le ricevute (l'archivio è
 * locale) e il controllo normale non le cerca più (messaggi già letti, invii oltre la finestra).
 * Se ci sono schede "in attesa", rilegge la casella dal loro invio più vecchio senza toccarla.
 * Al massimo una volta l'ora, salvo `forza`.
 */
export async function recuperaRicevuteArretrate(config, { forza = false } = {}) {
  if (!forza && Date.now() - ultimoRecupero < INTERVALLO_RECUPERO_MS) return { nuove: 0 };
  const dal = dalInvioPiuVecchioInAttesa(await cronologiaPec(config));
  if (!dal) return { nuove: 0 };
  ultimoRecupero = Date.now();
  return controllaRicevuteSdi(config.pec, config.sdi.percorsoArchivio, config, { dal });
}

/** Data (giorno prima, per i fusi) dell'invio più vecchio ancora senza ricevute, o null. */
export function dalInvioPiuVecchioInAttesa(schede) {
  const date = schede.filter((s) => s.stato === 'in-attesa').map((s) => new Date(s.dataInvio).getTime());
  return date.length ? new Date(Math.min(...date) - 24 * 60 * 60 * 1000) : null;
}

// Stato di un singolo invio dalle ricevute archiviate qui (legate dal progressivo nel nome file).
function valutaInvio(invio, ricevute, fornitore) {
  const prefisso = `${generaNomeFileXml(fornitore, invio.progressivoInvio).replace(/\.xml$/i, '')}_`;
  const proprie = ricevute.filter((r) => r.nomeFile.startsWith(prefisso))
    .sort((a, b) => a.data.localeCompare(b.data));
  const ultima = [...proprie].reverse().find((r) => TIPI_ACCETTAZIONE.has(r.tipo) || r.tipo === 'NS');
  let stato = 'in-attesa';
  if (invio.esito === 'errore-invio') stato = 'errore-invio';
  else if (ultima) stato = TIPI_ACCETTAZIONE.has(ultima.tipo) ? 'accettata' : 'scartata';
  return { stato, proprie, ultima };
}

/**
 * Scrive nella fattura l'esito SDI (`invii[].esitoSdi`) degli invii che hanno una ricevuta di
 * accettazione o scarto archiviata qui e ancora non lo riportano: gli altri dispositivi lo
 * leggono con la sincronizzazione senza interrogare la PEC. Non sovrascrive un esito già scritto.
 * @returns {Promise<number>} invii aggiornati
 */
export async function registraEsitiSdi(config) {
  const ricevute = await listaTutteRicevute(config.sdi.percorsoArchivio);
  let aggiornati = 0;
  for (const m of await listMesiFatturati()) {
    const fattura = await getInvoice(m.anno, m.mese, m.clienteId);
    let modificata = false;
    for (const invio of fattura?.invii ?? []) {
      // Dato vecchio: mancata consegna salvata come «scartata».
      if (invio.esitoSdi && esitoNormalizzato(invio.esitoSdi) !== invio.esitoSdi) {
        invio.esitoSdi = esitoNormalizzato(invio.esitoSdi);
        modificata = true;
        aggiornati += 1;
        continue;
      }
      if (invio.esitoSdi || invio.esito === 'errore-invio' || !ricevute.length) continue;
      const { stato, ultima } = valutaInvio(invio, ricevute, config.fornitore);
      if (stato !== 'accettata' && stato !== 'scartata') continue;
      invio.esitoSdi = { stato, tipo: ultima.tipo, data: ultima.data, ...(ultima.errori?.length && { errori: ultima.errori }) };
      modificata = true;
      aggiornati += 1;
    }
    if (modificata) await saveInvoice(m.anno, m.mese, m.clienteId, fattura);
  }
  return aggiornati;
}

/**
 * Una scheda per fattura (anno/mese/cliente): lo stato è quello dell'ultimo invio, perché
 * un rinvio sostituisce i tentativi precedenti (scartati o senza risposta); questi restano
 * in tentativiPrecedenti. Le ricevute si legano all'invio dal progressivo nel nome file
 * IT<piva>_<progressivo>_<TIPO>... Ordinate dalla più recente.
 * @returns {Array<{ ...ultimoInvio, stato: 'errore-invio'|'accettata'|'scartata'|'in-attesa', ricevute, tentativiPrecedenti }>}
 */
export function raggruppaCronologia(invii, ricevute, fornitore) {
  const perInvio = invii.map((invio) => {
    const { stato, proprie, ultima } = valutaInvio(invio, ricevute, fornitore);
    // Esito registrato nella fattura da un altro dispositivo: ha priorità e, senza i file
    // locali, fornisce data ed errori alla scheda.
    const registrato = invio.esitoSdi?.stato && invio.esito !== 'errore-invio' ? esitoNormalizzato(invio.esitoSdi) : null;
    const ricevuteScheda = proprie.length || !registrato ? proprie : [{ tipo: registrato.tipo, data: registrato.data, errori: registrato.errori }];
    return { ...invio, stato: registrato?.stato ?? stato, ricevute: ricevuteScheda, ultimaRicevuta: ultima ?? null };
  }).sort((a, b) => b.dataInvio.localeCompare(a.dataInvio));

  const perFattura = new Map();
  for (const invio of perInvio) {
    const chiave = `${invio.clienteId}|${invio.anno}|${invio.mese}`;
    const scheda = perFattura.get(chiave);
    if (scheda) scheda.tentativiPrecedenti.push(invio);
    else perFattura.set(chiave, { ...invio, tentativiPrecedenti: [] });
  }
  // Un invio accettato (anche non recapitato) vale per la fattura: un reinvio scartato come duplicato non la riporta tra gli scarti.
  return [...perFattura.values()].map((scheda) => {
    if (scheda.stato === 'accettata') return scheda;
    const accettato = scheda.tentativiPrecedenti.find((t) => t.stato === 'accettata');
    if (!accettato) return scheda;
    const { tentativiPrecedenti, ...testa } = scheda;
    return { ...accettato, tentativiPrecedenti: [testa, ...tentativiPrecedenti.filter((t) => t !== accettato)] };
  });
}

async function listaRicevuteArchivio(percorsoArchivio, prefissoNomeFile) {
  // Le ricevute sono smistate in <archivio>/<anno>/<esito>/ (Accettate/Rifiutate/...); si
  // scandiscono anche la cartella archivio e le sue sottocartelle esito direttamente, per
  // restare compatibili con l'eventuale struttura pre-smistamento per anno.
  let sottodirArchivio = [];
  try {
    sottodirArchivio = (await readdir(percorsoArchivio, { withFileTypes: true }))
      .filter(e => e.isDirectory())
      .map(e => e.name);
  } catch { /* cartella archivio non ancora creata */ }
  const cartelleEsito = Object.values(SOTTOCARTELLE);
  const cartelleAnno = sottodirArchivio.filter(nome => /^\d{4}$/.test(nome));
  const cartelle = [
    percorsoArchivio,
    ...cartelleEsito.map(c => path.join(percorsoArchivio, c)),
    ...cartelleAnno.flatMap(anno => cartelleEsito.map(c => path.join(percorsoArchivio, anno, c))),
  ];
  const ricevute = (await Promise.all(cartelle.map(async (cartella) => {
    let file;
    try {
      file = await readdir(cartella);
    } catch {
      return []; // cartella non ancora creata: nessuna ricevuta qui
    }
    const trovati = file.filter((f) => f.startsWith(prefissoNomeFile) && f.toLowerCase().endsWith('.xml'));
    return Promise.all(trovati.map(async (nomeFile) => {
      const percorso = path.join(cartella, nomeFile);
      const tipo = riconosciTipo(nomeFile);
      const info = await stat(percorso);
      const ricevuta = { nomeFile, tipo: tipo.codice, descrizione: tipo.descrizione, data: info.mtime.toISOString() };
      // Solo per le notifiche di scarto (NS) si legge il contenuto per estrarre il
      // dettaglio errori SDI: le altre ricevute non hanno <ListaErrori> da mostrare.
      if (tipo.codice === 'NS') {
        ricevuta.errori = estraiErroriScarto(await leggiConRiprova(percorso));
      }
      return ricevuta;
    }));
  }))).flat();
  return ricevute.sort((a, b) => b.data.localeCompare(a.data));
}

// Vero se esiste almeno una fattura ancora "in-attesa" di risposta SDI il cui ultimo
// invio è avvenuto entro la finestra di attesa: in tal caso vale la pena interrogare la
// PEC. Fatture con invio più vecchio della finestra sono considerate "in ritardo" e non
// giustificano più il polling automatico da sole (si presume risposta persa/da gestire
// a mano). Invii ripetuti a distanza di minuti/ore sulla stessa fattura non fanno perdere
// la finestra: conta solo il dataInvio più recente di ciascuna fattura.
async function inAttesaRispostaRecente(config) {
  const mesi = await listMesiFatturati();
  const fatture = await Promise.all(mesi.map((m) => getInvoice(m.anno, m.mese, m.clienteId)));
  const ora = Date.now();
  for (const invoice of fatture) {
    const ultimoInvio = invoice?.invii?.at(-1)?.dataInvio;
    if (!ultimoInvio) continue;
    if (ora - new Date(ultimoInvio).getTime() > FINESTRA_ATTESA_RISPOSTA_MS) continue;
    const { stato } = await statoSdiFattura(invoice, config);
    if (stato === 'in-attesa') return true;
  }
  return false;
}

let timerPolling = null;

// Avvia il controllo periodico in background; richiamato all'avvio del server.
// Ad ogni giro rilegge la config per rispettare il flag pollingAbilitato anche se
// cambiato a runtime dall'utente in Impostazioni, senza dover riavviare il servizio.
// Se la config IMAP non è compilata, il ping semplicemente non troverà nulla da fare
// e loggerà l'errore ad ogni giro (visibile in sdi.log) finché non viene configurata.
export function avviaPollingSdi(getConfig, minuti) {
  fermaPollingSdi();
  const intervalloMs = Math.max(1, minuti) * 60 * 1000;
  timerPolling = setInterval(() => controllaRicevuteSePossibile(getConfig), intervalloMs);
}

// Un giro del polling (usato anche dai lavori in background del core embedded, senza timer).
export async function controllaRicevuteSePossibile(getConfig) {
  const config = await getConfig();
  if (!config.sdi.pollingAbilitato) return;
  // Ricevute già archiviate qui (es. dal desktop) ma non ancora riportate nella fattura sincronizzata.
  await registraEsitiSdi(config).catch((err) => sdiLogger.warn('Registrazione esiti SDI non riuscita', { err: err.message }));
  if (await inAttesaRispostaRecente(config)) await controllaRicevuteSdi(config.pec, config.sdi.percorsoArchivio, config);
  await recuperaRicevuteArretrate(config);
}

export function fermaPollingSdi() {
  if (timerPolling) clearInterval(timerPolling);
  timerPolling = null;
}

# Informativa sulla privacy

Ultimo aggiornamento: 2026-12-29

**Fogli & Fatture** gira sul tuo computer. L'autore non ha server che ricevano i tuoi dati e non raccoglie, né vede, né conserva nessuna informazione su di te o sulla tua attività.

## Dove stanno i tuoi dati

- **Archivio:** anagrafiche, clienti, timesheet, fatture e ricevute SDI sono file sul tuo computer, nella cartella dati che scegli tu.
- **Cartella sincronizzata:** se scegli una cartella gestita da un servizio di sincronizzazione (per esempio Dropbox, OneDrive, Google Drive), i file sono trattati da quel servizio secondo la sua informativa.
- **Segreti:** password della PEC, chiavi API e token di accesso sono nel portachiavi del sistema operativo, mai nei file dati né nei backup.
- **Backup:** sono cifrati con la password che imposti tu. Se la perdi, l'autore non può recuperarli.

## Servizi esterni contattati

L'app contatta un servizio per le funzioni che lo richiedono. Alcuni controlli partono da soli:

- fonti fiscali e proroghe, anche con l'AI se è disponibile
- aggiornamenti dell'app
- lettura periodica della PEC e dei wallet Bitcoin, se li hai configurati

I servizi:

- **Server PEC:** invio delle fatture allo SDI e ricezione delle ricevute, con il gestore della tua casella.
- **Email ai clienti:** il PDF passa al programma di posta del computer, che lo spedisce con la casella configurata lì.
- **Banca d'Italia:** cambi di riferimento per le fatture in valuta.
- **Agenzia delle Entrate, INPS, Normattiva, Gazzetta Ufficiale, FatturaPA:** scaricamento di documenti, modelli e fonti normative ufficiali.
- **mempool.space e blockstream.info:** verifica degli incassi e dei movimenti Bitcoin. Ricevono indirizzi dei wallet o codici delle transazioni.
- **cryptolabel.io:** solo se lo attivi. Riceve gli indirizzi delle controparti.
- **CoinGecko, Binance, Kraken, Coinbase:** prezzo del Bitcoin. Ricevono la data e l'ora di cui serve il prezzo.
- **Intelligenza artificiale:** l'app usa il primo servizio disponibile in questo ordine e, se non risponde, passa al successivo.
  1. Gemini con la tua chiave (Google)
  2. Gemini da riga di comando, `agy` (Google)
  3. GitHub Copilot da riga di comando, `gh copilot` (GitHub)
  4. Claude con la tua chiave (Anthropic)
  5. Groq con la tua chiave (Groq)
  6. modello locale, Ollama o LM Studio (un programma sul computer o sul server indicato nelle impostazioni)
  - I programmi a riga di comando vengono usati se sono già installati e hanno l'accesso eseguito, senza chiavi nell'app.
  - Ogni servizio si può escludere in Impostazioni → AI.
  - Eccezione: l'aggiornamento dell'elenco dei codici ATECO, avviato a mano, usa Gemini se la sua chiave è configurata, anche se è escluso.
  - Ogni servizio tratta i dati secondo la propria informativa.
- **Dati inviati all'AI con il tuo consenso** (una volta, oppure permanente):
  - Assistente AI: la domanda, gli ultimi 10 messaggi e, quando servono, totali di fatturato e incassi, imposte stimate, scadenze, F24, bollo, crediti, regole fiscali ed elenco delle fatture con il **nome del cliente**.
  - Ordine dei crediti F24: codici tributo, anni, importi e date dei crediti e delle prossime scadenze.
  - File Bitcoin in formato non riconosciuto: nomi delle colonne e prime righe. Indirizzi, codici delle transazioni ed etichette sono sostituiti da codici; date e importi restano leggibili.
  - L'assistente non legge dall'archivio partita IVA, codice fiscale, indirizzi, email, PEC, codice destinatario, IBAN, password e chiavi. Quello che scrivi nella domanda viene inviato così com'è.
- **Dati inviati all'AI senza richiesta di consenso:**
  - CSV della banca con colonne mai viste: solo i nomi delle colonne, non i movimenti.
  - Spiegazioni, controllo delle fonti fiscali, ricerca delle proroghe ed elenco dei codici ATECO: testi di legge, regole fiscali e domande fisse, senza dati dell'archivio.
- **Server MCP:** se lo attivi, il programma AI collegato può leggere gli stessi dati dell'assistente, nome dei clienti compreso.
- **Servizi di archiviazione cloud (Dropbox, OneDrive, Google Drive):** solo se li colleghi.
- **Accesso con Google:** solo se lo attivi.
- **GitHub:** controllo e scaricamento degli aggiornamenti dell'app.

Ogni servizio contattato via internet riceve anche il tuo indirizzo IP. Google, GitHub, Anthropic e Groq possono trattare i dati anche fuori dall'Unione europea, per esempio negli Stati Uniti: valgono le condizioni e le garanzie di ciascuno.

L'autore non è parte di questi scambi e non ne riceve copia.

## Analisi e tracciamento

Nessuna telemetria, nessuna analisi d'uso, nessun cookie di tracciamento, nessuna pubblicità.

## I tuoi diritti

I dati sono tuoi e restano sul tuo dispositivo: puoi consultarli, esportarli ed eliminarli in qualsiasi momento cancellando la cartella dati.

## Modifiche

Eventuali modifiche a questa informativa sono pubblicate in questo file, con la data di aggiornamento.

## Contatti

Per domande sulla privacy apri una segnalazione su GitHub, oppure segui [SECURITY.md](SECURITY.md) per le questioni di sicurezza.

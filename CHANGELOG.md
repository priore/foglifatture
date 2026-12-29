# Changelog

Tutte le modifiche rilevanti al progetto sono documentate in questo file.

Formato basato su [Keep a Changelog](https://keepachangelog.com/it-IT/1.1.0/).

## [Unreleased]

## [1.19.0] - 2026-12-29

### Added
- **Metodo di ogni incasso**
  - Nella tappa «Incassa» si può indicare il metodo di ciascun incasso
  - L'export per il commercialista riporta il metodo indicato
  - «Bitcoin» si indica solo registrando l'incasso in BTC, che salva la transazione
- **Bollo trimestrale pagato**
  - Ogni trimestre si può segnare come pagato, con possibilità di annullare
  - I promemoria e l'assistente AI non considerano più dovuto il bollo segnato come pagato
- **Anno di riferimento dei versamenti INPS**
  - Il nuovo versamento INPS può indicare l'anno a cui si riferisce
  - La stima degli F24 e il prospetto della dichiarazione usano gli acconti registrati con quell'anno
  - Per farli contare, eliminare e reinserire i versamenti INPS già registrati senza anno
- **Importazione ZIP senza cartella archivio SDI**
  - Un solo avviso spiega che le ricevute non si possono importare, con il collegamento alle Impostazioni
- **Regole fiscali 2027**
  - Incluse le regole 2027, con i riferimenti ai Testi unici in vigore dal 1 gennaio; vanno confermate in Impostazioni
  - I valori non ancora pubblicati (INPS, soglie in attesa della legge di bilancio) restano segnati come provvisori anche dopo la conferma
  - Il piano F24 avvisa quando gli acconti INPS dell'anno successivo usano gli ultimi valori pubblicati

### Changed
- **Diciture del regime forfettario dal 2027 (D.Lgs. 117/2026)**
  - Fatture (file XML e PDF) e note di credito (file XML) con data dal 1 gennaio 2027 citano gli artt. 234 (IVA) e 235 (ritenuta d'acconto)
  - La dicitura sulla ritenuta dichiara che il reddito è soggetto a imposta sostitutiva
  - La dicitura del bollo cita dal 1 gennaio 2027 solo l'art. 6, comma 2, del DM 17 giugno 2014, in tutti i modelli di stampa
  - Le fatture a clienti esteri fuori campo IVA (natura N2.1) non richiamano l'art. 234 e mantengono la dicitura estera
  - Fino al 31 dicembre 2026 restano le diciture precedenti, anche ristampando o rigenerando in seguito
  - Anche la nota di credito di un cliente estero usa le diciture in vigore alla sua data
- **Privacy e consenso all'AI**
  - L'informativa elenca tutti i servizi contattati e i dati inviati
  - Il consenso permanente va dato di nuovo, perché il testo è cambiato
  - Il salvataggio delle Impostazioni non riporta il consenso a un valore precedente
- **Pagina F24**
  - Fino al secondo acconto (30 novembre, o il primo giorno lavorativo dopo) si apre sull'anno precedente, se contiene scadenze, crediti o versamenti
  - Dopo quella data si apre sull'anno in corso
  - «Versato» e «Residuo da versare» non contano più i contributi INPS
- **Prospetto per la dichiarazione**
  - L'intestazione indica il modello «Redditi PF» dell'anno successivo a quello d'imposta
  - Il PDF e il quadro RW avvisano quando i righi sono stati verificati sul modello di un altro anno
- **Regole fiscali**
  - I campi che non cambiano i calcoli sono indicati come «solo informativo»
- **Date in formato italiano**
  - Riepilogo prima dell'invio allo SDI
  - Nota di credito
  - Elenco dei versamenti F24
  - Tabelle di importazione
- **Pagina Fatture**
  - Il sottotitolo indica che la tariffa oraria si imposta nella scheda del cliente
- **Messaggi PEC e SDI mai inviati all'AI**
  - Rimossa l'opzione nascosta che permetteva di inviare all'AI il contenuto dei messaggi dello SDI ricevuti via PEC
  - Se era stata attivata nel file di configurazione, ora non ha più effetto e non viene inviato nulla
- **Soglia annua uguale in dashboard e in fattura**
  - La dashboard usa la soglia delle regole fiscali dell'anno, come l'emissione della fattura
  - In Impostazioni il campo della soglia è in sola lettura; per un limite più basso c'è «Limite personale di sicurezza»
- **Riferimenti di legge del forfettario dal 2027**
  - Aiuto, nota sull'aliquota del 5% e spiegazione AI citano il D.Lgs. 117/2026 per il periodo dal 1 gennaio 2027
- **Guida al login con Google**
  - Le istruzioni spiegano passo per passo come ottenere Client ID e Client Secret nella console di Google
  - Il Client Secret si inserisce solo in Impostazioni → Login: se è scritto nel file di configurazione del backend non ha effetto e il login resta disattivato
  - Chi lo aveva messo nel file deve inserirlo di nuovo nelle Impostazioni, controllare che compaia «Login attivo» e poi cancellare quella riga

### Fixed
- **Acconti e crediti di INPS e imposta**
  - I due acconti INPS sono uguali (40% e 40%) invece di 32% e 48%
  - Nessun credito stimato per un anno ancora aperto o senza acconti registrati
  - Il testo sui crediti non promette più la compensazione automatica: vanno riportati a mano nel modello F24
- **F24 stimato senza maggiorazione non dovuta**
  - Le righe di saldo e primo acconto e il PDF precompilato non comprendono più la maggiorazione dello 0,40%, e la loro somma è il «Totale»
  - Chi paga nel periodo di differimento scarica il PDF con maggiorazione dal nuovo pulsante «Scarica F24 con maggiorazione»
- **Soglie degli acconti**
  - L'acconto dell'imposta sostitutiva non è dovuto solo sotto 52 euro
  - È in unica soluzione a novembre se la prima rata non supera 103 euro
  - Le stesse soglie valgono per gli acconti sulle cripto-attività (codici 1728 e 1729)
  - Il saldo sulle cripto-attività (codice 1727) si versa solo sopra 12 euro
- **Bollo trimestrale rinviato**
  - Ogni trimestre mantiene il proprio codice tributo (2521, 2522, 2523), anche con un versamento unico
  - A 5.000 euro esatti il versamento non si rinvia
  - Il II trimestre si rinvia anche quando il I è a zero
  - La scadenza di fine febbraio negli anni bisestili è il 29
- **Scadenze**
  - A gennaio e febbraio restano visibili il IV trimestre di bollo e Intrastat e la IV rata INPS dell'anno precedente
  - Una proroga sposta solo la scadenza a cui si riferisce
  - Le proroghe sono ricontrollate più spesso, in particolare da maggio a luglio
  - Quando le regole dell'anno non sono ancora pubblicate, l'avviso lo dice invece di chiederne la conferma
- **File XML della fattura**
  - Corretti il riepilogo IVA con la rivalsa INPS (errore SDI 00422) e le ore con molti decimali (errore SDI 00423)
  - Il numero civico vuoto viene omesso
  - Apostrofi, virgolette, trattini lunghi e simbolo dell'euro vengono sostituiti con caratteri ammessi
  - Caratteri non ammessi, testi troppo lunghi, numero civico non valido e numero fattura non valido (errore SDI 00425) sono segnalati prima dell'invio
  - Le causali lunghe vengono divise
  - Provincia, codice fiscale, codice destinatario e CAP sono scritti nel formato richiesto
  - Una fattura estera salvata senza i dati per clienti esteri chiede di essere rigenerata
- **Fatture estere**
  - L'anteprima mostra le diciture in base alla data della fattura
  - Chi aveva confermato le regole fiscali prima dell'introduzione del Testo unico IVA ottiene le nuove diciture senza dover confermare di nuovo
- **Importazione di file XML**
  - La rivalsa INPS viene letta
  - Le ore con più decimali già salvate non sono più sostituite da quelle arrotondate
- **Scarto SDI**
  - Il suggerimento del codice 00301 indica dove correggere la partita IVA del fornitore
  - Il suggerimento del codice 00305 indica la scheda del cliente
  - Il suggerimento del codice 00404 spiega cosa controllare in Fatture e Corrispettivi e non propone più un rimedio che non funziona
- **Promemoria di scarto**
  - Nessun promemoria per una fattura reinviata e in attesa di risposta
  - Il termine di 5 giorni si conta a giorni di calendario italiani, escluso quello di ricezione dello scarto
  - Un file fattura illeggibile non ferma più i promemoria delle altre
  - Senza una data di scarto leggibile, il promemoria ricorda il termine di 5 giorni senza contare i giorni residui
- **Ricevute SDI**
  - L'esito del cliente con rifiuto (EC02) non risulta più accettato
  - Riconosciuta la ricevuta di impossibilità di recapito del flusso tra privati
  - Riconosciuto anche il file dei metadati del flusso tra privati, oltre a quello della Pubblica Amministrazione
- **Fatture d'acquisto arrivate via PEC**
  - Restano non lette nella casella, perché l'app non le archivia
  - Sono segnalate con una sola notifica, anche quando l'email è priva di identificativo
- **Email allegate danneggiate nei messaggi dello SDI**
  - Se un'email contenuta nel messaggio è illeggibile, il messaggio resta non letto nella casella
  - L'errore è scritto nel registro dell'app una sola volta
- **Importazione dal Cassetto Fiscale**
  - L'esito positivo compare come conferma, non più come errore
- **Impaginazione e testi**
  - Il pulsante «Genera fattura» non termina più con «n.» senza numero
  - Nel riepilogo «Regole fiscali» etichette e valori non sono più attaccati
  - Il suggerimento «?» non esce più dal bordo dello schermo e non viene tagliato nelle tabelle
  - Il popup del codice di GitHub Copilot è leggibile con il tema chiaro
  - Il campo importo della nota di credito ha lo stesso stile degli altri campi
  - L'esempio nella casella della chat non è più tagliato
- **Rimandi nelle Impostazioni**
  - La nota di «Backup Automatico» non indica più una voce che non esiste
  - La nota di «Regole fiscali» non indica più una sezione che non esiste

## [1.18.0] - 2026-12-26

### Added
- **Manuale utente**
  - Manuale completo del programma, pagina per pagina, con immagini numerate, didascalie e un riferimento di tutti i componenti
  - Capitolo sulla prima configurazione guidata

### Changed
- **Testo unico IVA (D.Lgs. 10/2026)**
  - Dal 1 gennaio 2027 le diciture delle fatture a clienti esteri citano il nuovo testo unico al posto del DPR 633/72
  - Le fatture emesse fino al 31 dicembre 2026 restano invariate

### Fixed
- **Scadenze fiscali**
  - L'etichetta indica il servizio AI che ha risposto: Claude non compare più come Gemini
  - Le proroghe proposte senza ricerca web (Groq) sono segnate «da confermare»
- **Login e Privacy**
  - I testi a schermo indicano che si possono autorizzare più indirizzi email
- **Mancata consegna e attestazione di trasmissione SDI**
  - La fattura vale come emessa: nella Cronologia PEC compare «Emessa, non recapitata» e non più «Scartata da SDI» o «In attesa di SDI»
  - Non è più segnalata come scartata in «Da fare»
  - Non genera più le notifiche di scarto
  - Resta tra le fatture da incassare
  - Non si può più rigenerare e ammette la nota di credito
  - Un reinvio scartato come duplicato non annulla più la fattura già emessa
  - I dati già salvati come scartati con mancata consegna sono letti e riscritti come emessi
- **Monitoraggio fonti normative**
  - Il contatore delle modifiche mostra i plurali corretti («fonti modificate», «proposte AI»)

## [1.17.0] - 2026-12-13

### Added
- **Prima configurazione guidata**
  - Al primo avvio un messaggio spiega perché serve configurare l'app e quanto ci vuole
  - Due passi brevi: il primo cliente (con o senza timesheet) e i propri dati (nome e partita IVA)
  - «Più tardi» è sempre disponibile; la card «Per iniziare» resta per il resto
- **Completa i dati prima della fattura**
  - Prima di scaricare l'XML o inviare allo SDI un solo popup chiede i dati anagrafici ancora mancanti, di fornitore e cliente

## [1.16.0] - 2026-12-10

### Added
- **Regole fiscali delle cripto-attività**
  - Impostazioni → Regole fiscali: nuova card «Cripto-attività» con valori e fonti
  - Aliquota del 33% sulle plusvalenze con il testo di legge consultabile, controllato come le altre fonti
  - Fonti aggiornate visibili anche con le regole già confermate, i cui valori restano invariati
- **Cerca in tutta l'app**
  - Pulsante «Cerca» in cima al menu, anche con ⌘K (Ctrl+K su Windows): apre una finestra di ricerca
  - Trova pagine, passi delle Impostazioni, clienti e fatture (per numero o per cliente) e le apre con Invio
  - Voce «Nuova fattura», che apre la pagina Fatture sul mese in corso
- **Scorciatoie da tastiera**
  - Alt+1…6 (⌥ sul Mac): Dashboard, Timesheet, Fatture, Clienti, F24, Impostazioni
  - La combinazione compare passando sul menu
  - ⌘S (Ctrl+S su Windows): salva subito le ore del Timesheet, anche con il cursore in una cella
- **Linguaggio più semplice**
  - Etichette in italiano semplice al posto dei termini tecnici (per esempio «Codice transazione» invece di TXID)
  - Il termine tecnico resta nel «?» accanto, che si apre al passaggio o al tocco
- **PEC più facile da configurare**
  - Server e porte stanno in «Impostazioni avanzate» (aperte solo se non è stato scelto un gestore noto)
  - «Prova connessione» usa i dati presenti nel modulo, senza doverli salvare prima
  - Per provare server, porte o casella diversi da quelli salvati occorre reinserire la password
- **Fattura del mese in un percorso chiaro**
  - Timesheet: nuovo pulsante «Crea fattura», che apre la fattura dello stesso cliente e mese
  - Il mese scelto resta lo stesso passando dal Timesheet alle Fatture
  - Fatture: la pagina è in tre tappe, Prepara, Emetti e Incassa
  - Fatture: la pagina si apre sulla tappa giusta per lo stato della fattura
  - Fatture: lo stato verso lo SDI (non inviata, in attesa, consegnata, scartata con il motivo) è sempre visibile sotto l'indicatore delle tappe
  - Fatture: «Scarica fattura elettronica (XML)» e «Scarica PDF» sono nel menu «Altro»
  - Fatture: prima di ogni invio allo SDI (fattura e nota di credito) compare un riepilogo da confermare
- **Dashboard: card «Per iniziare»**
  - Cinque passi: dati del fornitore, il primo cliente, la casella PEC, il backup automatico, la prima fattura
  - Si spunta da sola e ogni voce apre la pagina giusta
  - Nel passo «La prima fattura», il pulsante «Importa storico» serve per le fatture già emesse
  - Sparisce a lavoro finito o con «Nascondi»
- **Dashboard: card «Da fare»**
  - In cima: mesi da fatturare, fatture da inviare allo SDI, scartate o senza ricevuta
  - E poi fatture scadute da incassare, F24 in scadenza e backup non riuscito
  - Un contatore accanto a «Dashboard» nel menu indica quante voci ci sono
- **Timesheet: salvataggio automatico**
  - Le ore si salvano da sole, anche prima di cambiare mese, cliente o pagina
  - L'app chiede cosa fare solo quando il salvataggio non riesce o le ore sono state cambiate altrove
- **Caricamento ed errori sempre visibili**
  - Clienti, Impostazioni, Fatture e Timesheet non restano più bianchi: mostrano il caricamento, un errore con «Riprova» o un invito ad aggiungere il primo cliente
  - Gli errori imprevisti mostrano un avviso invece di passare inosservati

### Changed
- **Regole fiscali, assistente AI, Importa e Backup in posti più chiari**
  - Regole fiscali: passo di Impostazioni (non più tab della dashboard)
  - Regole fiscali: i banner della dashboard portano lì
  - Assistente AI: voce nel menu che apre un pannello laterale, apribile da qualsiasi pagina
  - Assistente AI: la conversazione resta tra una pagina e l'altra
  - Menu: «Importa dati» e «Backup e ripristino» sono voci proprie sotto Impostazioni
  - I segnalibri salvati verso le vecchie posizioni continuano a funzionare
- **F24 e Bitcoin in un solo posto**
  - Le tab della dashboard non ci sono più: le loro funzioni stanno nelle pagine «F24» (ex «Versamenti F24») e «Bitcoin», dove le card non si possono più riordinare
  - In dashboard resta una riga di sintesi per ciascuna, con «Apri»
- **Menu e dashboard più semplici**
  - Menu raggruppato: Lavoro del mese (Dashboard, Timesheet, Fatture, Clienti), Fisco (F24, Bitcoin, Cronologia PEC), Sistema (Impostazioni)
  - La voce di menu e il titolo «Fattura Pro-Forma» diventano «Fatture»
  - Il sottotitolo del menu mostra la denominazione del fornitore invece di un testo fisso, troncata se lunga
  - Dashboard: «Da fare» e «Fatture da incassare» in testa
  - Dashboard: l'ordine salvato delle card torna una volta a quello predefinito
  - Dashboard: le note di legge si aprono con un pulsante «i»
  - Dashboard: nella card della soglia per competenza il grafico compare solo con «Mostra dettaglio»
- **Fatture: invio e incasso più protetti**
  - Prima di reinviare allo SDI una fattura già inviata e ancora in attesa dell'esito, o con consegna non riuscita, compare una conferma
  - Il pulsante di invio è disattivato per le fatture già accettate
  - I pulsanti di incasso sono disattivati, con il motivo, finché la fattura non è generata o è già saldata
- **Altre modifiche**
  - Timesheet: l'errore di salvataggio resta visibile finché non si riprova
  - Timesheet: «Esporta CSV per import VMS» passa nel nuovo pulsante «Altro»
  - Importa storico: anno e mese del timesheet si scelgono con il selettore del mese
  - Fattura: il suggerimento sull'email mancante del cliente rimanda a Clienti
  - Impostazioni: descrizioni aggiornate nei passi Login e AI

### Fixed
- **Fatture dei clienti disattivati**
  - Si aprono dalla pagina Fatture (cliente segnato «disattivato»), senza poterne creare di nuove
  - Le fatture scadute, scartate o senza ricevuta restano in «Da fare» e nella ricerca
- **Import ZIP: avviso sui numeri**
  - Ricaricando una fattura già in archivio sullo stesso mese e cliente non compare più «numero già presente»
  - Cambiando il cliente scelto gli avvisi dell'anteprima si aggiornano
- **Zeri iniziali persi dai vecchi import XML**
  - Ricaricando lo stesso file XML tornano gli zeri di progressivo di invio, CAP e partita IVA del cliente
- **Numerazione con storico a sezionale**
  - Con numeri importati come `S1/12` il numero successivo riparte dal progressivo (12) e non più dalla cifra del sezionale
- **Fatture**
  - Riaprendo una fattura, residuo e saldo risultano corretti (a fattura saldata gli incassi in BTC e in valuta risultano disattivati, con il motivo)
  - Rigenerando una fattura salvata da versioni precedenti l'incasso registrato non va più perso
- **Bitcoin: prezzi al 31/12**
  - Premendo il tasto Invio con il campo vuoto o non valido non viene salvato nulla
  - Premendo due volte il tasto Invio il prezzo viene salvato una volta sola
  - Cambiando anno mentre si cambia l'exchange di riferimento, i prezzi dell'altro anno non vengono toccati
  - Se il salvataggio di un prezzo non riesce, il Quadro RW resta visibile e si può riprovare
  - Accettati solo numeri scritti in cifre
- **Altre correzioni**
  - Dashboard: in finestre strette riquadri e card vanno a capo senza uscire dal bordo
  - Dashboard: il selettore dell'anno mostra il valore
  - PEC: «Prova connessione» con il server di invio che rifiuta la connessione mostra il messaggio in italiano
  - Dashboard: in «Fatture da incassare» l'indicazione «parziale, residuo» va a capo sotto il numero della fattura
  - Finestre strette: in F24, Bitcoin e Timesheet card, pulsanti e tabella delle ore non escono più dal bordo né restano tagliati
  - Finestre strette: in Clienti i campi restano dentro le card
  - Impaginazione più uniforme: stessa distanza tra le card, riquadri di riepilogo a tutta larghezza
  - Fatture: in finestre strette l'anteprima va sotto i moduli, a tutta larghezza
  - F24: quando le regole fiscali non sono confermate compare «non ancora confermate»
  - Titoli ripetuti tolti da Impostazioni (Fornitore, PEC) e dalla card «Valore BTC detenuti»
  - Popup: il doppio clic su un pulsante non preme più anche ciò che sta sotto
  - Pulsanti di riga e di card più uniformi: stessa larghezza e testo centrato

### Security
- **Protezione dai siti web malevoli**
  - L'app, usata dal browser, rifiuta ora i comandi inviati di nascosto da altri siti aperti nello stesso browser
  - Un altro sito non può quindi modificare o cancellare i dati, né riavviare l'app
  - La protezione vale anche senza login configurato
  - Non è richiesta alcuna azione

## [1.15.0] - 2026-12-06

### Added
- **Bitcoin: indirizzi ricordati nell'import dalla blockchain**
  - Un indirizzo può essere ricordato come exchange, wallet proprio o persona
  - Le transazioni con quell'indirizzo ricevono in automatico il tipo suggerito (acquisto, trasferimento, ricevuto) e l'etichetta
- **Bitcoin: conferma di una transazione importata**
  - Compare l'indirizzo della controparte (mascherato) e una spiegazione di cosa significano exchange, wallet proprio e persona
  - Il costo o ricavo in euro è precompilato con il prezzo BTC/EUR del minuto della transazione (o la chiusura del giorno se manca l'orario)
    - La fonte è indicata e il valore è sempre modificabile a mano
- **Bitcoin: registro, tipi ed exchange**
  - Toccando un movimento del registro si apre il dettaglio a schede (origine, valori, wallet, indirizzo e TXID con copia, note)
  - L'import stima il tipo dai dati della transazione (mining dalle coinbase, probabile acquisto per i prelievi a molti destinatari)
  - Ogni transazione ha il link ai dettagli su blockchain.com
  - Riconoscimento automatico degli exchange tra le controparti, facoltativo e disattivato di default, con avviso privacy dedicato
    - Con il riconoscimento, l'indirizzo della controparte viene inviato a cryptolabel.io e il risultato resta salvato sul computer

### Changed
- **Liste di scelta**
  - Possono mostrare sotto ogni voce una breve descrizione
  - La usa «Ricorda indirizzo come» nell'import Bitcoin
- **Installazione su macOS**
  - In «Elementi login e estensioni» il servizio compare come «FogliFatture-Backend» invece di «node»
  - Per le installazioni esistenti serve rieseguire lo script di installazione
- **Bitcoin**
  - Nell'import dalla blockchain ogni transazione mostra lo stato «ricevuto» o «inviato» e l'indirizzo di provenienza o di destinazione, anche per le proposte già salvate
  - Per un movimento di un anno prima del 2026 l'avviso spiega che il registro non calcola quell'anno e che i BTC non spesi restano nel saldo degli anni successivi, invece di dire che le cifre dichiarate potrebbero cambiare

### Fixed
- **macOS: dati su Dropbox o OneDrive con file «solo online»**
  - Il servizio in background non resta più in «Errore interno del server» (dashboard, fatture, numerazione, backup, ricevute SDI)
  - I file mancanti vengono scaricati automaticamente alla prima lettura
- **Richieste e indirizzi non validi**
  - Un anno non valido nell'indirizzo (per esempio «abc») non blocca più il server: le rotte fiscali rispondono con un errore chiaro
  - Le richieste senza corpo o con JSON non valido non danno più «Errore interno del server»
- **Sicurezza**
  - Fatture e timesheet rifiutano anno, mese o cliente non validi nell'indirizzo
  - Prima un codice cliente scritto apposta nell'indirizzo poteva leggere o scrivere file fuori dalla cartella dei dati, comprese le impostazioni
  - Anche gli indirizzi con caratteri malformati rispondono con errore chiaro
- **Import XML**
  - Reimportando una fattura già presente restano incassi, nota di credito, scadenza di pagamento e invii
  - Un XML con un altro numero per lo stesso mese e cliente viene rifiutato invece di sostituire la fattura
  - Le note di credito (TD04, TD08) non vengono più importate come fatture, anche dagli archivi ZIP
  - Numero fattura, progressivo di invio, CAP e partita IVA restano come scritti nel file, zeri iniziali compresi
  - Reimportare una fattura inviata dall'app non la segna più come accettata
    - Resta l'esito reale dell'invio
  - Per le fatture con più righe l'imponibile è la somma delle righe, non più solo la prima (escluse quelle con Natura N1)
- **Pagamenti da CSV**
  - Un doppio clic su «Conferma» non registra più due volte lo stesso incasso
  - Una fattura è già selezionata solo se è l'unica con residuo uguale all'importo, e per un solo movimento
    - Per gli altri movimenti la stessa fattura si può comunque scegliere, in fondo all'elenco
  - Gli incassi con causale che inizia con «Saldo» (per esempio «Saldo fattura n. 12») non vengono più ignorati
    - Si saltano solo le righe di saldo del conto
  - Gli importi con il punto decimale (1234.56) non vengono più letti cento volte più grandi
  - I file separati da virgola e i testi tra virgolette che contengono il separatore vengono letti correttamente
- **AI**
  - Gli strumenti da riga di comando usati come provider AI partono in una cartella vuota e non in quella del programma
  - Gli strumenti da riga di comando non ricevono più il segreto di sessione e le chiavi API configurate nell'app
- **Numerazione**
  - Con fatture importate dallo storico con numeri come «12/2025» l'emissione non si blocca più
    - La sequenza continua dal progressivo (13)
- **Clienti e Pubblica Amministrazione**
  - Clienti: un Codice Destinatario di 6 caratteri (Pubblica Amministrazione), per esempio arrivato da un import XML, non blocca più il salvataggio dell'anagrafica
  - Clienti della Pubblica Amministrazione: con un Codice Destinatario di 6 caratteri emissione di fatture e note di credito, XML e invio vengono fermati con un messaggio, perché il formato per la PA non è supportato
- **Archivio cloud**
  - Due conflitti sullo stesso file a brevissima distanza non sovrascrivono più la copia di sicurezza in «conflitti»
  - Un singolo accesso rifiutato dal provider o una richiesta respinta come incompleta non scollegano più subito l'account
    - L'app riprova, anche all'avvio se risulta scollegato, e chiede di ricollegare solo se il rifiuto si ripete
  - Ricollegando l'account viene rifiutato un account diverso da quello dell'archivio, per non mescolare dati e numerazione (per gli archivi collegati prima di questa versione, dopo la prima sincronizzazione riuscita)
  - Se l'apertura dell'archivio non riesce, non risulta più attivo a metà
  - Su un'installazione nuova, senza i dati del fornitore, «Carica i miei dati» e «Apri archivio trovato» non falliscono più
- **Fatture in valuta estera e XML**
  - Fattura con valuta estera: «Rigenera fattura» mantiene valuta e cambio già salvati, e cambiando la data della fattura il cambio viene ripreso per il nuovo giorno
  - Fattura XML con valuta estera: la divisa resta EUR, come gli importi, e il corrispettivo nella valuta scelta compare nella causale con cambio, data e fonte
    - Il campo in Fattura si chiama ora «Controvalore in valuta estera»
  - Fattura XML: con rivalsa INPS l'importo da pagare in «Dati pagamento» comprende la rivalsa, come il totale del documento e il QR del PDF
- **Cronologia PEC**
  - L'esito SDI (accettata/scartata, data e motivo dello scarto) viene scritto nella fattura dal primo dispositivo che riceve la ricevuta e letto dagli altri
  - Se l'esito manca nella fattura, le ricevute già lette dalla casella vengono recuperate, invece di restare «in attesa»
- **Bitcoin**
  - Un doppio clic su «Conferma» di una transazione importata non crea più due movimenti uguali
  - Il controllo automatico delle transazioni non perde più quelle nuove quando tra due controlli ne arrivano più di 25 (legge fino a 4 pagine, fermandosi alla prima già nota)
  - Nell'import da file una virgoletta spaiata non unisce più due righe
- **Altre correzioni**
  - Finestre di conferma: premendo Esc si chiude solo la conferma, non più anche il modulo che sta sotto
  - Dashboard: nella card «Fatture da incassare» la colonna «Data incasso» non viene più tagliata

## [1.14.0] - 2026-11-11

### Added
- **Quadro RW Bitcoin: prezzo EUR/BTC al 31/12 automatico**
  - Valore iniziale e IVCA vengono recuperati e salvati da soli a anno concluso, con la fonte mostrata accanto al prezzo
  - Il prezzo resta correggibile a mano («Inserito a mano») e si può ripristinare il valore automatico
  - Exchange di riferimento: il prevalente per numero di operazioni (da import CSV Binance, Coinbase, Kraken, One Trading) o scelto a mano
  - Prezzi automatici da Binance, Kraken e Coinbase
- **Altre novità**
  - Calendario: toccando l'anno (o il mese) si apre una griglia di anni per saltare rapidamente a una data lontana
  - Importa storico ZIP: l'anteprima avvisa se una fattura ha un numero già in archivio o ripetuto nello ZIP
  - Menu laterale compresso: passando il mouse si espande sopra il contenuto e si ricomprime all'uscita
    - Il clic sull'icona resta il comando manuale

### Fixed
- **Interfaccia**
  - Termini d'uso su schermi bassi: scorre solo il testo, le due caselle restano visibili per intero
  - Navigando con la tastiera (Tab) i pulsanti mostrano ora l'anello di focus
  - Testi secondari e valori in ambra più leggibili (contrasto aumentato), etichette più grandi e pulsanti più alti
  - I font sono inclusi nell'app: nessuna richiesta a servizi esterni all'avvio, funzionano anche offline
- **Impostazioni**
  - Tolti i pulsanti «Indietro» e «Avanti» in fondo, resta solo «Salva»
  - I passi si scelgono dal menu
  - La barra delle schede non compare più doppia sul desktop
  - Il gestore password del browser non propone più di salvare le password PEC e le chiavi API quando si cambia pagina
- **Archivio e import**
  - Import di un file troppo grande: messaggio chiaro invece di «Errore interno del server»
  - Archivio su cloud: se un file non è ancora scaricato dal servizio, la lettura viene ripetuta invece di fallire con «Unknown system error -11» (esportazione backup e lettura dei dati)
  - Cartella archivio ricevute SDI non più sostituita da quella predefinita quando si salvano altre impostazioni
- **Altre correzioni**
  - Calendario scadenze: con gestione separata INPS non compaiono più le rate fisse artigiani/commercianti
  - L'anno scelto resta lo stesso passando tra Dashboard, Timesheet, Fattura, Bitcoin e F24
  - Bitcoin: «Riepilogo in dashboard» apre la dashboard Bitcoin invece di quella principale
  - Il doppio clic su «Genera fattura» non può più lasciare un numero saltato nella numerazione: le emissioni ravvicinate vengono eseguite una alla volta

## [1.13.0] - 2026-11-09

### Added
- **Archivio su Google Drive con accesso tramite account**
  - Si collega con il login Google, senza installare il client del servizio
  - Stato, «Sincronizza ora», file in conflitto e «Scollega» nello stesso passo
- **Migrazione guidata dell'archivio cloud**
  - Chi ha l'archivio nella vecchia cartella di Dropbox, OneDrive o Google Drive trova un avviso con un solo pulsante
  - Nulla si sposta finché non si conferma e nessun dato viene cancellato
- **Liste lunghe: filtro per iniziale**
  - Nelle liste con ricerca e nella pagina Clienti, con più di 8 voci, c'è una riga di iniziali
  - Un tocco filtra per quella lettera, un secondo tocco la toglie
  - Il filtro si combina con la casella di ricerca

### Changed
- **Pulsanti d'azione colorati**
  - I pulsanti con sfondo neutro hanno ora un colore in base all'azione (verde, blu, rosso), come gli altri
- **Dashboard: avviso sulle regole fiscali in cima**
  - L'avviso sta sempre sotto l'anno e sopra i ricavi cumulati
- **Dashboard: nuovo ordine predefinito delle card**
  - Soglia e accantonamento affiancati, composizione, grafico andamento a tutta larghezza, poi scadenze e fatture da incassare
  - Il nuovo ordine si applica anche a chi aveva già un ordine salvato: chi aveva riordinato le card le ritrova nell'ordine predefinito
- **Archivio su Dropbox e OneDrive nella cartella `Apps/FogliFatture`**
  - Chi ha già l'archivio in `FogliFatture` lo sposta con la migrazione guidata

### Fixed
- **Archivio cloud: accesso non più valido**
  - Se il provider rifiuta il rinnovo dell'accesso, l'app chiede di ricollegare invece di mostrare un errore tecnico

## [1.12.0] - 2026-11-05

### Added
- **Importa storico con tabbar superiore**
  - Le sezioni si scelgono da una tabbar in alto, come nella Dashboard
  - Il menu laterale mostra solo la voce «Importa storico», senza sotto-voci
- **Giacenza Bitcoin dichiarata a mano**
  - Nel registro BTC un nuovo pulsante «Dichiara giacenza» per indicare i BTC posseduti senza storico dei movimenti
  - Una giacenza per wallet
    - Entra nel saldo e nel quadro RW
  - Il costo di acquisto è facoltativo: se manca, compare un avviso e la plusvalenza di una futura vendita risulta pari all'intero ricavo
  - Se il wallet ha già una giacenza, un popup chiede se sommare o sovrascrivere
  - Le transazioni importate dal wallet precedenti alla giacenza sono segnalate come possibili duplicati
- **Menu laterale con icone e comprimibile**
  - Ogni voce e sotto-voce ha un'icona monocolore
  - Un pulsante a destra del titolo comprime il menu alle sole icone o lo riespande
  - La scelta resta memorizzata
- **Elimina cliente**
  - In Clienti, accanto a «Disattiva» e «Riattiva», un pulsante per eliminare definitivamente un cliente
  - Disponibile solo se il cliente non ha fatture, note di credito o timesheet compilati
    - Altrimenti il pulsante è disattivato e spiega perché
  - Richiede conferma
    - Deve restare almeno un cliente attivo

### Changed
- **Cronologia PEC**
  - Una scheda per ogni fattura inviata, con le sue ricevute SDI collegate
  - Percorso a tappe
    1. Inviata
    2. Risposta SDI
    3. Esito (accettata o scartata)
  - In alto riepilogo e fatture da risolvere (scartate, invio non riuscito, nessuna ricevuta da oltre 48 ore), con errore SDI e pulsante per aprire la fattura
  - Un rinvio sostituisce i tentativi precedenti: la fattura mostra l'esito dell'ultimo invio e i precedenti stanno in un elenco apribile, con riga colorata in base all'esito
  - Archivio paginato a 20 schede per volta
- **Moduli di inserimento a popup**
  - Si aprono in un popup al centro invece che dentro la pagina
    - Incasso in BTC
    - Incasso in valuta estera
    - Registra uscita e ingresso manuale BTC
    - Conferma delle transazioni importate
    - Colonne del file BTC
    - Nuovo versamento F24
  - Titolo e pulsanti restano fissi mentre i campi scorrono
  - Un tap fuori dal popup o Esc chiudono senza salvare
- **Fattura: ordine delle azioni**
  - I pulsanti seguono i passi dell'emissione
    1. Genera fattura
    2. Invia PEC a SDI
    3. Scarica XML FatturaPA
    4. Invia email al cliente
    5. Scarica PDF
- **Indirizzi web nei testi**
  - Gli indirizzi citati nelle istruzioni (per esempio dove ottenere una API key) sono link che si aprono nel browser
- **Dashboard Bitcoin**
  - Il pulsante «Registro e import» è ora in fondo alla card «Valore BTC detenuti»
- **Dashboard: titolo per sezione**
  - Il titolo in alto segue la scheda aperta (Dashboard, Bitcoin, F24, Regole fiscali, AI)
- **Popup con testo o liste lunghe**
  - Titolo e pulsanti restano fissi in alto e in basso mentre il contenuto scorre
- **Icona dell'app**
  - Nuova icona su macOS e Windows

### Fixed
- **Conferma prima di eliminare**
  - Eliminare un pagamento di una fattura, un credito F24 o un versamento F24 ora chiede conferma
- **Incasso parziale in dashboard**
  - Nelle fatture da incassare l'importo digitato non torna più al residuo
- **Crediti F24 compensati**
  - Dopo un F24 con compensazione il credito usato risultava più grande invece che consumato
  - Il residuo ora scende dell'importo compensato e un credito esaurito sparisce dall'elenco
  - Un credito già compensato non può più essere riutilizzato per errore
- **Ricevute SDI: «Controlla ora»**
  - Non mostra più un errore quando una email ricevuta contiene allegati non riconosciuti

## [1.11.0] - 2026-10-26

### Added
- **Scelta dell'archivio al primo avvio sul desktop**
  - Se sul computer ci sono client Dropbox, OneDrive o Google Drive, prima dei termini d'uso un popup propone di tenere l'archivio nella loro cartella
  - Si può restare in locale
  - Nessun login, il client è già collegato all'account
- **Icona dell'app**
  - Nuova icona per l'app
- **Archivio su cloud**
  - In Impostazioni → Percorso dati si può tenere l'archivio nella cartella dei client Dropbox, OneDrive o Google Drive installati sul computer, per usarlo su più computer
  - Si sceglie il servizio da un popup
  - La sottocartella FogliFatture è fissa
    - La cartella del servizio si può cambiare con la finestra di sistema
  - Nessun login né chiave: il client è già collegato all'account
  - Prima di usarla l'app avvisa del rischio di dati e numeri fattura non allineati tra più computer
- **Registro di numerazione**
  - Ogni fattura e nota di credito prenota il proprio numero in un file condiviso dell'archivio
  - Un numero prenotato da un altro dispositivo, con la fattura non ancora sincronizzata, non viene riusato
  - Se nella numerazione mancano dei numeri, la pagina Fattura mostra un avviso che non blocca l'emissione
- **Controllo della sequenza prima dell'emissione**
  - Fatture e note di credito si bloccano con la spiegazione se l'archivio ha anomalie
  - Due fatture con lo stesso numero, nate da due dispositivi, si sistemano da sole: il documento non ancora inviato passa al primo numero libero
  - Un numero prenotato e mai usato in fondo alla sequenza si libera dopo 10 minuti
  - Numeri duplicati, copie in conflitto del cloud o file estranei nella cartella delle fatture, copie in conflitto del registro
  - I buchi nella sequenza non bloccano
- **Apri archivio esistente**
  - In Impostazioni → Percorso dati, per usare un archivio già presente in una cartella senza spostare i dati attuali

### Changed
- **Menu laterale fisso**
  - Scorre solo il contenuto a destra, il menu resta sempre visibile
- **Cartella delle ricevute SDI**
  - Se sta dentro la cartella dati viene salvata in forma relativa, così lo stesso archivio funziona su più dispositivi
  - I percorsi già salvati vengono convertiti da soli
  - Una cartella fuori dall'archivio resta com'è
- **Backup a blocchi**
  - I nuovi backup sono cifrati a blocchi: anche quelli grandi si ripristinano senza occupare molta memoria
  - I backup creati finora si ripristinano ancora
  - I percorsi dei file contenuti nel backup vengono controllati prima di scrivere
- **Calendario a popup**
  - Tutti i campi data e il selettore del mese aprono un calendario al centro dello schermo
  - Titolo che indica il campo che si sta compilando, con una breve descrizione
  - Pulsanti OK e Annulla
    - Un tap fuori dal calendario chiude senza modificare il valore
  - Icona del calendario grigia in tema chiaro, bianca in tema scuro
- **Liste di scelta a popup**
  - Menu a tendina (anni, tipi, valute, paesi, clienti, modelli AI) aperti in un popup al centro
  - Titolo, breve descrizione e pulsanti OK e Annulla
  - Casella di ricerca nelle liste lunghe per filtrare le voci
- **Conferme e avvisi a popup**
  - Al posto delle finestre del browser, con OK a sinistra e Annulla a destra
  - Il pulsante di conferma porta il nome dell'azione (Elimina, Emetti, Reinvia…)
  - Riguarda
    - Eliminazione movimento BTC
    - Disattivazione cliente
    - Rigenera token
    - PEC di prova
    - Nota di credito
    - Fattura scartata
    - Soglia forfettario
    - Invio dati all'AI
- **Codice ATECO e sede INPS**
  - Scelta dall'elenco in un popup con ricerca, come le altre liste
- **Pulsanti dei popup uniformi**
  - Conferma verde a sinistra, Annulla rosso tenue a destra, stessa dimensione

### Fixed
- **Navigazione**
  - Aprendo una pagina (per esempio Privacy) si parte sempre dall'alto
- **Menu laterale**
  - Il nome «Consulente» non compare più finché non è impostato il fornitore
- **Rilevamento OneDrive**
  - Riconosciuta la cartella `OneDrive-Personale` del sistema in italiano, senza doppioni
- **Avvio senza rete**
  - I font non bloccano più l'apertura dell'app: senza connessione o con rete lenta compare subito, con i font di sistema finché non arrivano quelli dell'app
- **Notifiche di scadenza del bollo trimestrale**
  - Non partivano mai
    - Ora arrivano insieme a F24, crediti e Intrastat
- **Controllo delle fonti normative**
  - Non si ferma più alla prima fonte che non risponde
- **Copie in conflitto del cloud**
  - Non vengono più lette come fatture, quindi non falsano numerazione, ricavi ed esportazioni
- **Pulsante tema**
  - Con il tema scuro di sistema e nessuna scelta salvata mostra l'icona giusta (sole) e il primo clic passa al tema chiaro
- **Liste di scelta con valore iniziale**
  - Paese del cliente e numero di rate del saldo F24 mostrano subito il valore corrente
- **Calendario**
  - I giorni restano selezionabili nei campi data senza limiti di data minima o massima
- **Campo data nelle fatture da incassare**
  - Mantiene l'aspetto compatto della tabella

## [1.10.0] - 2026-10-21

### Added
- **Da accantonare**
  - Nella dashboard, quanto mettere da parte per imposta e contributi
  - Quota prudente costante sugli incassi, mostrata nelle fatture da incassare, nella registrazione di incassi in BTC o valuta estera e nell'import CSV dei pagamenti
  - Totale accantonato dell'anno e cassa residua dopo ogni scadenza F24, con avviso di scoperto
- **Nota di credito (TD04)**
  - Nella pagina Fattura, per una fattura già accettata dallo SDI
  - Storno totale o parziale, con conferma esplicita
    - Una nota per fattura
  - Prende il prossimo numero della sequenza, con XML collegato alla fattura stornata, download e invio PEC
  - La fattura stornata esce dal dovuto e dai ricavi per competenza
    - Se era già stata pagata, l'app segnala la somma da rimborsare
- **Prospetto per la dichiarazione dei redditi**
  - Nel tab F24 una card a larghezza piena con i valori da riportare nel modello Redditi PF
  - Quadro LM (ricavi, reddito, contributi, imposta sostitutiva, acconti, saldo o credito), quadro RR per la gestione separata e rigo RX31
  - Caselle disposte come nel modello ufficiale, con colonna e titolo, come nel quadro RW: un clic copia il valore
  - Le caselle a zero non si mostrano
  - Perdite pregresse, crediti d'imposta ed eccedenze della dichiarazione precedente non sono noti all'app: le caselle sono evidenziate «da controllare» e rimandano alla nota
  - PDF del quadro LM compilato sul modello ufficiale dell'Agenzia delle Entrate, con codice fiscale, numero modulo e dicitura «bozza da verificare»
  - Il modello si scarica dal sito dell'Agenzia al primo uso: se esce una nuova edizione la stampa si blocca con un messaggio chiaro
- **Card Quadro RW come il modello ufficiale**
  - Le caselle replicano colonne e righi del Redditi PF
  - RW1 con colonne 1-34 e RW8 con colonne 1-6, ciascuna con numero e titolo
  - Clic su una casella per copiarne il valore, importi in euro interi
  - Valore iniziale (colonna 7) calcolato anche per i lotti acquistati nell'anno, con campo per il prezzo al 31/12 dell'anno precedente
- **Avviso coefficiente unico**
  - Spunta «Ho altre attività con coefficiente di redditività diverso» nel passo Fornitore
  - Segnala in dashboard e nel piano versamenti che l'app calcola con un solo coefficiente
- **Stime provvisorie e trasparenza**
  - Le stime fiscali sono marcate come provvisorie se le regole dell'anno non sono confermate o non sono state verificate da oltre 12 mesi
  - Badge "provvisorio" sui versamenti stimati F24
  - Sotto il piano: anno delle regole, data di verifica, data di conferma e link alle fonti
- **PDF F24 con dicitura "bozza da verificare"**
  - Riga a margine, senza coprire i campi del modello
    - Con regole provvisorie riporta anche l'anno
  - Pulsante di scaricamento attivo solo dopo aver spuntato "Ho verificato gli importi"
- **Avvisi di verifica**
  - Prima dell'emissione della fattura, nel riepilogo delle plusvalenze BTC e accanto all'export per il commercialista
  - Le note non entrano mai nel PDF, nell'XML né nel CSV
- **Termini d'uso**
  - Accettazione esplicita al primo avvio e dopo ogni aggiornamento dei termini
  - Approvazione specifica separata della clausola di limitazione di responsabilità
- **Gestione cliente**
  - Nuovo selettore per cliente in Clienti
  - Timesheet e fatture: fatture a importo calcolato o libero
  - Solo fatture: importo sempre libero, senza scelta calcolato/libero né tariffa oraria
  - Con un cliente "solo fatture" selezionato la voce Timesheet sparisce dal menu, dinamicamente al cambio cliente
  - Se tutti i clienti attivi sono "solo fatture", Timesheet resta sempre nascosto

### Changed
- **Colori dei pulsanti uniformati**
  - In tutte le viste e i popup
  - Palette pastello per categoria di azione (avanzamento, salva/conferma, esporta/scarica, AI, elimina/scarta), identica per tutte le azioni della stessa categoria
  - Tonalità distinguibili anche da chi ha difficoltà con i colori, leggibili in tema chiaro e scuro
- **Clienti per categoria**
  - Le informazioni di ogni cliente sono suddivise in sotto-card
    - Anagrafica
    - Sede
    - Regime IVA estero
    - Dati PDF timesheet
    - Gestione
    - Email
    - Pagamento
    - Template
- **Checkbox in tema scuro**
  - Bordo delle caselle non spuntate più visibile
- **Pagamenti registrati in Fattura**
  - Ogni incasso è una card con data, importo e pulsante Elimina
  - Transazione BTC come chip con icona ₿ e TXID abbreviato, che apre mempool.space
  - Incasso in valuta estera con importo, cambio e fonte in un badge sotto la riga

### Fixed
- **Fatture ricevute via PEC**
  - Il controllo delle ricevute SDI ricorda le email già viste con fatture ricevute e non le rielabora se tornano «non lette»
- **Ricevute SDI da PEC**
  - Riconosciute anche quando arrivano in email annidate dentro altre email, e quando usano la struttura XML ufficiale dello SDI
  - Le fatture ricevute nella casella non vengono più scambiate per ricevute
- **Percorso dati**
  - Chi aveva spostato i dati con la versione precedente può ricollegarli indicando la stessa cartella in Impostazioni, senza spostare nulla
- **Import fatture XML e ZIP**
  - Le fatture ricevute (cedente diverso dall'operatore) non vengono più importate come emesse né creano clienti fittizi
    - Nell'anteprima ZIP risultano ignorate
- **F24 cripto**
  - Il campo rateazione delle righe 1727 e 1728 riporta 0101 per il pagamento in unica soluzione, come da Risoluzione 10/E del 2024
- **Nota import BTC in Impostazioni → Fornitore**
  - Indica la vista Bitcoin (Importa BTC) come posizione delle proposte da confermare, al posto della dashboard
- **Percorso dati spostato**
  - Dopo «Sposta dati qui» e un riavvio l'app ritrova la cartella scelta invece di ripartire vuota
  - Il percorso scelto è salvato in un file locale fuori dalla cartella dati, quindi non si perde più
  - Se la cartella non è raggiungibile (disco scollegato) l'avvio si ferma con un messaggio chiaro, senza creare un archivio vuoto
  - Chi aveva già spostato i dati con la versione precedente deve ripristinare il percorso a mano: i dati sono intatti nella cartella scelta
    1. Individuare la cartella dei dati
       - È la cartella scelta in precedenza in Impostazioni → Percorso dati
       - Dentro c'è il file `config.json`
       - Copiarne il percorso completo
    2. Creare il file di collegamento nella cartella `backend` dell'app
       - macOS: aprire il Terminale e incollare, sostituendo il percorso
         `echo '{"percorso":"/percorso/della/cartella/dati"}' > ~/Library/Application\ Support/FogliFatture/backend/.percorso-dati.json`
       - Windows: aprire `%LOCALAPPDATA%\FogliFatture\backend` e creare con il Blocco note un file chiamato `.percorso-dati.json` (salvare come «Tutti i file»)
       - Contenuto del file su Windows, con i percorsi scritti con `/` oppure con `\\`: `{"percorso":"D:/Dati/FogliFatture"}`
    3. Riavviare l'app
       - Riavviare il computer, oppure uscire e rientrare dall'account di sistema
       - All'apertura ricompaiono fornitore, clienti, fatture e timesheet
- **Installazione da terminale**
  - Git mancante non blocca più l'installazione
  - Gli script installano Git e Node.js se assenti: winget su Windows, Homebrew o Command Line Tools su Mac
  - README: istruzioni Windows 11 riviste (Sicurezza di Windows, Smart App Control) e passo di installazione Git

## [1.9.0] - 2026-10-19

### Added
- **Registro BTC e plusvalenze**
  - Tracciamento di ingressi e uscite di bitcoin con calcolo delle plusvalenze da redditi diversi
  - Lotti di carico ricavati dalle rate incassate in BTC, più ingressi manuali per BTC acquistati o ricevuti altrove
  - Uscite (vendita, spesa, trasferimento) con costo di carico LIFO e anteprima della plusvalenza prima di salvare
  - Tabella movimenti con colonna «Tipo» che indica l'origine di ogni riga (fattura, manuale, import da file o automatico)
  - Minusvalenze riportate negli anni successivi, aliquota e regole lette dalle regole fiscali dell'anno
  - Nuova voce «Bitcoin» nel menu con Registro BTC e Importa BTC
  - Card «Plusvalenze» e riepilogo nella tab Bitcoin della dashboard
  - Valore in tempo reale di 1 BTC e dei BTC detenuti: card in cima alla vista Bitcoin
  - Nella tab Bitcoin della dashboard «Valore BTC di mercato», «Valore BTC detenuti» e «Valore attuale» sono le prime card
- **Quadro RW e imposta sulle cripto-attività**
  - Calcolo dell'imposta dello 0,2% proporzionale ai giorni di detenzione
  - Card «Quadro RW» con saldo, valore al 31/12 inserito dall'utente, giorni di possesso e imposta dovuta
  - Righe 1715, 1727, 1728 e 1729 nel piano F24, con acconti già versati sottratti dal saldo
  - Nuove sezioni nell'export per il commercialista: registro lotti, uscite e riepilogo cripto
- **Import automatico transazioni BTC**
  - Proposte di import da confermare o scartare, mai registrate in automatico
  - Controllo periodico degli indirizzi configurati, con doppio provider e conferme minime
  - Import da file CSV/JSON (Sparrow, Electrum, Kraken, Binance, Coinbase, One Trading) con mappatura colonne proposta dall'AI per i formati sconosciuti
  - Disattivato di default, si abilita in Impostazioni → Fornitore dopo aver accettato l'avviso privacy

## [1.8.0] - 2026-10-16

### Added
- **Rivalsa INPS nei template fattura**
  - La riga «Rivalsa INPS 4%» compare nel PDF quando la rivalsa è attiva
  - Presente in tutti e 5 i template fattura
  - Nota accanto all'impostazione che spiega l'effetto sul bollo
- **Suggerimento AI sull'ordine dei crediti F24**
  - Pulsante "Suggerisci ordine con AI" nella card Crediti compensabili
  - Propone in che ordine usare i crediti (prima i verticali, poi gli orizzontali) con una motivazione breve, tenendo conto delle scadenze e della soglia di 5.000 €
  - Invia all'AI importi e codici tributo: chiede conferma a ogni richiesta ("Sì, questa volta" / "Sì, sempre")
  - Consenso permanente attivabile in Impostazioni → AI
- **Codice sede INPS nell'F24**
  - Scelta della sede da un elenco ufficiale con ricerca
  - Disponibile in Impostazioni → Fornitore con gestione separata
  - Il codice viene stampato nella sezione INPS dell'F24 in PDF
- **Card regole fiscali dell'anno in dashboard**
  - Riepilogo di aliquote, soglie, scadenze di saldo e acconti e aliquota gestione separata, in cima alla tab Regole fiscali
- **Avvisi in dashboard sulle regole fiscali**
  - Il banner segnala anche una proposta di aggiornamento normativo da verificare e la modifica di una fonte ufficiale
- **Notifiche fiscali in background**
  - Il backend notifica automaticamente gli eventi fiscali rilevanti mentre l'app è in esecuzione
  - F24 in scadenza entro 7 giorni o già scaduto senza pagamento
  - F24 programmato: ultimo giorno per annullare l'addebito bancario
  - Bollo trimestrale in scadenza entro 7 giorni (con rinvii già applicati)
  - Credito F24 che raggiunge la data di utilizzo
  - Regole fiscali: nessuna regola confermata per l'anno corrente, oppure aggiornamento disponibile
  - Intrastat trimestrale in scadenza entro 7 giorni (solo se VIES attivo e clienti UE presenti)
  - Errori IMAP/PEC: notifica una sola volta dopo 3 cicli consecutivi falliti, non ad ogni giro
  - Tutte le notifiche rispettano il toggle "Notifiche desktop abilitate" e la deduplicazione 24 ore
- **Chat AI nella dashboard**
  - Nuova tab «AI» per interrogare i propri dati in linguaggio naturale, senza uscire dall'app
  - Legge gli stessi dati aggregati del server MCP (fatturato, incassi, scadenze, F24, bollo, crediti, fatture)
  - Sola lettura: non emette fatture, non modifica dati e non invia nulla
  - Anagrafica, codice fiscale, IBAN e credenziali non sono accessibili
  - Domande suggerite sotto la casella di inserimento, cliccabili
  - Chiede il consenso prima di inviare dati fiscali al provider AI (per questa volta o sempre)
- **Server MCP in sola lettura**
  - I dati fiscali si possono interrogare dal client AI (Claude Desktop, Claude Code, ChatGPT, Gemini)
  - Esposti solo dati aggregati
    - Riepilogo anno
    - Scadenze
    - F24
    - Bollo trimestrale
    - Crediti
    - Elenco fatture
    - Regole fiscali
  - Mai esposti
    - Anagrafica
    - Codice fiscale
    - IBAN
    - Password e token
  - Non può emettere fatture, modificare impostazioni né inviare PEC
  - Disattivato di default: si abilita in Impostazioni → AI, che mostra i comandi pronti da incollare

### Fixed
- **Stima F24: arrotondamenti e acconti INPS**
  - La stima dei versamenti segue le regole della dichiarazione
  - Reddito, imposta, saldi e contributo INPS in euro interi
  - Acconti INPS dell'anno successivo calcolati con l'aliquota dell'anno successivo
- **Acconto suggerito in dashboard coerente con il piano F24**
  - L'acconto dell'anno successivo usa ora la stessa base del piano
  - Imposta per cassa (incassi proiettati a fine anno), al netto dei contributi INPS versati
  - Nessun acconto se l'imposta è sotto la soglia di non dovuto
- **Uscita dal forfettario oltre 100.000 €**
  - L'avviso e il blocco del piano F24 scattano ora quando i ricavi incassati superano 100.000 €, non quando il reddito calcolato supera quella cifra
- **Bollo con rivalsa INPS**
  - La rivalsa concorre ora alla soglia di 77,47 € per l'imposta di bollo, come indicato nelle impostazioni (prima contava solo il compenso)
- **Checkbox con stile uniforme**
  - In Impostazioni (backup, polling SDI) e nella selezione dei file ZIP le checkbox ora hanno lo stesso aspetto dell'app
- **Descrizione delle notifiche desktop**
  - Il testo del toggle in Impostazioni → Promemoria e la nota di rilascio 1.7.0 elencavano anche notifiche di scadenze F24, bollo e aggiornamenti regole fiscali, non ancora attive
    - Ora descrivono solo le notifiche realmente presenti: promemoria timesheet, backup, ricevute SDI e monitoraggio fonti normative

### Changed
- **Bollo e dati di pagamento nel Fornitore**
  - Il passo «Tariffa & fiscali» di Impostazioni non esiste più
  - Soglia/importo bollo virtuale e dati di pagamento in fattura (IBAN, modalità, scadenza) sono card separate in Impostazioni → Fornitore
  - Le card del Fornitore sono suddivise in tab (Anagrafica, Fiscale, Fatturazione) con un unico Salva
- **Card INPS in Impostazioni**
  - Le impostazioni previdenziali (gestione, sede, altra copertura, rivalsa 4%) sono raccolte in una card separata
- **Monitoraggio fonti: testo dei PDF**
  - Le fonti normative in PDF vengono ora lette come testo
  - Le modifiche si rilevano sul contenuto, non sui byte del file
  - Le proposte di aggiornamento delle regole fiscali funzionano anche per le fonti PDF con testo archiviato
  - Ora monitorati anche Circolare INPS 8/2026, Risoluzione AdE 110/E/2019, Specifiche tecniche FatturaPA 1.9.1 e D.Lgs. 33/2025 (da fonti ufficiali)

## [1.7.0] - 2026-10-12

### Added
- **Monitoraggio fonti normative completo**
  - Le proposte AI funzionano anche con i documenti lunghi, quando il passaggio da leggere è lontano dall'inizio (per esempio L. 190/2014 e L. 662/1996)
  - Nuovi pulsanti "Applica proposte AI" e "Scarta proposte" in Impostazioni → Regole fiscali
    - Applicano o eliminano i valori proposti dall'AI
    - Le regole fornite con l'app non vengono modificate
  - Un avviso in fondo al pannello ricorda che una nuova legge non presente tra le fonti controllate non viene rilevata: per quella c'è la ricerca AI
- **Toggle globale notifiche desktop**
  - Nuovo campo in Impostazioni → Promemoria: disabilitando "Notifiche desktop abilitate" nessuna notifica viene mostrata (promemoria timesheet, backup, ricevute SDI, monitoraggio fonti normative)
  - Il promemoria fine mese è subordinato al toggle principale
  - Le notifiche funzionano su macOS e Windows
- **Compensazione crediti fiscali nell'F24**
  - Nuova card "Crediti compensabili F24" nella tab F24 della dashboard
  - Registrazione manuale di crediti fiscali (es. imposta sostitutiva pagata in eccesso, saldo a credito) con codice tributo, anno di riferimento, importo e data di disponibilità
  - La compensazione si applica al momento di creare un F24 (non modifica la stima): riduce le righe debitorie e traccia gli utilizzi nelle righe F24
  - Compensazione verticale (stesso codice tributo, es. 1792 su 1790/1791): esente dal limite dei 5.000 € e dal visto di conformità (Ris. AdE 110/E/2019)
  - Compensazione orizzontale: limitata a 5.000 €/anno
    - L'app avvisa che è richiesta la presentazione della dichiarazione almeno 10 giorni prima e, oltre la soglia, il visto di conformità (DL 124/2019 art. 3)
  - F24 a saldo zero: avviso che deve essere presentato esclusivamente per via telematica (D.L. 66/2014)
- **Rateizzazione saldo F24**
  - Nella card "Versamenti stimati F24" è possibile scegliere il numero di rate per saldo + I acconto (da 1 a 7, fino al 16 dicembre)
  - Il selettore calcola automaticamente le date di pagamento (primo giorno lavorativo, con slittamento di agosto), gli interessi erario (codice `1668`) e INPS (causale `DPPI`), le causali INPS rateizzate (`PXXR`/`P10R`), secondo il DM 21/5/2009 art. 5 e la tabella AdE
  - La scelta viene salvata e vale anche per il PDF F24 e la creazione degli F24 programmati
- **Fatture in valuta estera**
  - È possibile emettere fatture in USD, GBP, CHF e altre valute riconosciute dalla Banca d'Italia
  - Il campo *Valuta fattura* in Fattura Pro-Forma imposta la divisa della fattura (default EUR)
  - Il pulsante *Recupera cambio* ottiene il tasso ufficiale Banca d'Italia per la data della fattura, con ripiego automatico ai giorni precedenti in caso di festività
  - Il cambio viene congelato alla generazione e incluso nell'XML FatturaPA come `<Divisa>` e `<Causale>` con il controvalore in EUR (art. 13 c. 4 DPR 633/72)
  - Il pulsante *€ Registra incasso in valuta estera* registra l'incasso con importo, cambio e fonte
    - Il controvalore in euro è calcolato in automatico (importo diviso cambio)
- **Registro fonti normative**
  - Ogni valore nelle Regole fiscali mostra ora un pulsante 📄 accanto al riferimento normativo
  - Cliccando si apre un popup con l'estratto del testo di legge archiviato, con la citazione pertinente evidenziata in giallo e contesto circostante
  - Il popup include il link "Apri testo integrale" a Normattiva
  - I testi sono salvati sul computer (verificati e corretti rispetto al testo ufficiale)
  - Se il testo non è ancora archiviato per quella fonte, il pulsante non fa nulla, senza errori
- **AI ausilio normativo**
  - Pulsanti opzionali (richiedono un provider AI configurato in Impostazioni → AI)
  - **"Spiega con AI"** accanto alla checkbox *requisiti aliquota agevolata 5%* (Impostazioni → Fornitore): spiega in italiano semplice i requisiti di L. 190/2014 c. 65
  - **"Spiega con AI"** accanto alla checkbox *art. 7-septies* nel wizard cliente (visibile solo per privati extra-UE): spiega se le prestazioni rientrano nell'art. 7-septies DPR 633/72
  - Risposta in popup con formattazione markdown (titoli, elenchi, grassetto)
- **Interpretazione AI messaggi SDI non strutturati**
  - Disattivata di default: si abilita solo a mano, con `sdi.autorizzaAiPec: true` nel file di configurazione
  - I contenuti PEC non vengono mai inviati all'AI senza consenso esplicito
  - Fattura rifiutata dal cliente: l'AI legge il motivo scritto dal cliente e propone come correggere, in una notifica desktop
  - Allegati XML non classificabili dallo SDI: identifica il tipo di documento e se richiede attenzione
  - Email SDI senza allegati XML: valuta la rilevanza e mostra un sommario in notifica desktop se informativa o urgente

### Fixed
- **Regole fiscali: pannello aggiornamento**
  - Valori non leggibili nel confronto tra versione attiva e nuova
    - Ora mostrati correttamente
- **Bottoni poco visibili in dark mode**
  - Molti bottoni secondari risultavano invisibili o quasi su sfondo scuro in tutta l'app (Clienti, Fattura Pro-Forma, Versamenti F24, Impostazioni e wizard)
    - Ora hanno uno sfondo leggero che li rende riconoscibili come elementi cliccabili

### Changed
- **Impostazioni PEC: link conservazione AE trasformato in bottone**
  - Il link "Attiva la conservazione su Agenzia Entrate" è ora un pulsante separato dal testo
- **Installer versionless**
  - `.pkg` e `.exe` diventano file fissi `FogliFatture-*`, senza versione nel nome
  - Scaricano automaticamente l'ultima release disponibile su GitHub
  - Nessuna nuova build necessaria ad ogni rilascio
  - Versione specifica installabile da terminale
    - macOS: `FOGLIFATTURE_VERSION=1.5.0 installer -pkg FogliFatture-mac-universal.pkg -target CurrentUserHomeDirectory`
    - Windows: `FogliFatture-win-x64.exe /Version=1.5.0`

## [1.6.0] - 2026-10-08

### Added
- **Dashboard: tab F24**
  - Nuova tab dedicata con ordine cards riordinabile e persistito indipendentemente
  - **Bollo trimestrale**
    - Card dashboard con scadenze e importi del bollo virtuale per trimestre
    - Rinvii di legge automatici
      - Bollo 1° trimestre ≤ 5.000 € → versa con il 2°
      - Bollo 1°+2° trimestre ≤ 5.000 € → versa con il 3°
    - F24 precompilato scaricabile per ogni trimestre (codici 2521–2524)
    - Importi stimati dalla data fattura
  - **Stato F24 e versamenti automatici**
    - Piano versamenti con stati
      - Da pagare
      - Programmato
      - Pagato
      - Annullato
    - Al pagamento, righe inserite automaticamente con codice tributo corretto
    - Annullando il pagamento, le righe vengono cancellate
    - Calcolo automatico ultimo giorno per annullare addebito (3 giorni lavorativi prima)
    - Import Cassetto Fiscale non duplica versamenti già coperti da F24 pagato
  - **F24 precompilato scaricabile**
    - PDF su modello ufficiale AdE con dati contribuente e righe Erario/INPS precompilate
  - **Stima versamenti F24**
    - Card dashboard con scadenze calcolate per l'anno fiscale
      - Saldo e acconti imposta sostitutiva
      - Contributi INPS gestione separata
    - Gestione previdenziale configurabile nelle impostazioni forfettario
    - Deduzione automatica contributi INPS dalla base tassabile
    - Campo codice tributo opzionale nei versamenti F24
    - Rateizzazione INPS con interessi calcolati automaticamente (D.Lgs. 33/2025 art. 10)
      - Causale PXXR per prima rata
      - Causale P10R per rate successive
    - Avvisi in card
      - Regole fiscali non confermate per l'anno
      - Gestione previdenziale non configurata
- **Router AI a cascata (6 provider)**
  - Fallback automatico in cascata
    1. Gemini API key
    2. Google Antigravity CLI (OAuth Google)
    3. GitHub Copilot CLI (OAuth GitHub)
    4. Claude API key
    5. Groq API key
    6. LLM locale (Ollama/LM Studio)
  - Nessuna configurazione obbligatoria per chi ha un account Google o GitHub
  - Impostazioni → AI: tab per ogni provider con stato e pulsanti di login OAuth
  - Verifica stato provider su richiesta esplicita
  - LLM locale: URL custom con porta per server remoti o porte non standard

### Fixed
- **Scadenza INPS gestione separata**
  - Saldo + 1° acconto era 16 giugno anziché 30 giugno (Circ. INPS 8/2026)
- **Stima versamenti F24: soglia minima 1,03 €**
  - Righe sotto soglia escluse dal piano con avviso (Istr. Redditi PF 2026 §7)
- **Stima versamenti F24: maggiorazione**
  - La maggiorazione +0,40% non veniva più conteggiata come acconto versato nel calcolo del saldo

### Changed
- **Ristrutturazione menu laterale**
  - Clienti e Cronologia PEC ora voci dirette nel menu principale, non più in Impostazioni

## [1.5.0] - 2026-10-02

### Added
- **Avviso soglia alla generazione fattura**
  - Prima di generare una fattura, l'app calcola se il totale (incassato + da incassare + nuova fattura) supera le soglie del regime forfettario
  - Avviso con conferma obbligatoria se si supera la soglia 85.000 € (uscita dal regime l'anno prossimo)
  - Avviso con conferma obbligatoria se si supera la soglia 100.000 € (uscita immediata dal regime, IVA dovuta già da quella fattura)
  - Limite personale opzionale configurabile (es. 80.000 €) per una conferma anticipata rispetto alla soglia di legge
  - Dashboard: tre stati distinti ("ok", "uscita anno prossimo", "uscita immediata") con messaggi differenziati nelle card soglia per cassa e per competenza
- **Email separata per timesheet e per fattura**
  - Ogni cliente può avere indirizzi email distinti per l'invio del timesheet e per l'invio della fattura
  - Ciascun indirizzo accetta più destinatari separati da virgola
- **Regime forfettario: flag aliquota 5% e ISA**
  - In Impostazioni → Regime forfettario
  - Checkbox "Ho i requisiti per l'aliquota agevolata del 5%": disabilitata automaticamente se l'attività ha più di 5 anni o la data di inizio non è impostata
  - Checkbox "Soggetto a ISA": determina la ripartizione degli acconti (50/50 o 40/60)
- **Regole fiscali versionate**
  - Aliquote, soglie, scadenze e codici tributo del regime forfettario raccolti in pacchetto per anno (`regole/2026.json`)
  - Fonte normativa e link al documento ufficiale per ogni valore
  - Tab "Regole fiscali" in Dashboard mostra stato anno per anno, differenze rispetto al pacchetto attivo in tabella inline
  - Conferma pacchetto con un click
  - Banner avvisa quando l'aggiornamento non è confermato
  - Bottone "Spiega con AI" (Gemini) apre popup con spiegazione variazioni
- **Clienti esteri: IVA, diciture legali e Intrastat**
  - Ogni cliente ha ora i campi "Paese" (ISO 3166-1, es. IT/DE/US) e "Tipo soggetto" (azienda / privato)
  - **Wizard impostazioni clienti adattivo**
    - Provincia nascosta per clienti esteri
    - Codice SDI fisso "XXXXXXX"
    - Campo P.IVA accetta identificativi UE fino a 28 caratteri
  - Trattamento IVA automatico al momento della generazione
    - N2.1 inversione contabile per aziende UE (art. 7-ter DPR 633/72)
    - N2.1 non soggetta per aziende extra-UE
    - N2.1 art. 7-septies per privati extra-UE con servizi specifici
    - N2.2 per tutti gli altri casi
  - XML FatturaPA
    - CodiceDestinatario XXXXXXX
    - CAP 00000
    - Nessuna Provincia
    - IdPaese/Nazione dal paese del cliente
    - Blocco AltriDatiGestionali INVCONT per B2B UE
  - Dicitura legale corrispondente aggiunta come `<Causale>` nell'XML
  - Scadenze Intrastat trimestrali (25 del mese successivo a ogni trimestre) aggiunte al pannello scadenze fiscali se il fornitore è iscritto al VIES e ha clienti azienda UE attivi
  - Checkbox "Iscritto al VIES" in Impostazioni → Anagrafica fornitore
  - Campo Paese come lista a discesa (paesi UE e principali extra-UE) invece di campo libero
  - Default IT per clienti preesistenti
- **Rivalsa INPS 4% facoltativa**
  - Opzione per addebitare al cliente il 4% del compenso a titolo di rivalsa INPS (L. 662/96 art. 1 c. 212)
  - Attivabile globalmente in Impostazioni → Regime forfettario, sovrascrivibile per singolo cliente
  - Blocco `DatiCassaPrevidenziale TC22` aggiunto nell'XML FatturaPA quando attiva
  - La rivalsa entra nel totale fattura e nei ricavi ai fini della soglia forfettaria

### Fixed
- **Requisiti aliquota agevolata 5%**
  - L'aliquota ridotta non viene più applicata automaticamente per chi ha una data di inizio attività recente
  - Necessario spuntare esplicitamente "Ho i requisiti per l'aliquota agevolata del 5%" in Impostazioni → Regime forfettario (L. 190/2014 c. 65)
  - Chi non aveva i requisiti vedeva l'imposta stimata a un terzo del valore reale
- **Scadenze fiscali**
  - 4 ottobre aggiunto come festa nazionale dal 2026 (L. 151/2025)
  - Scadenze dall'1 al 19 agosto slittano al 20 agosto (D.Lgs. 33/2025 art. 11)
- **Altre correzioni**
  - Controllo aggiornamenti
    - Non dà più errore nelle installazioni che usano il ramo di sviluppo
  - Wizard impostazioni: aggiunto pulsante "Salva" nella barra in basso di ogni schermata
    - Prima era assente
    - Il salvataggio avveniva solo premendo "Avanti"

## [1.4.1] - 2026-09-30

### Added
- **Installer 1-click**
  - Pacchetto `.pkg` per macOS (Universal) scaricabile dalla pagina Release
  - Pacchetto `.exe` per Windows 10/11 (64-bit)
  - Nessun terminale né Node.js richiesti
  - Procedura guidata installa e avvia l'app come servizio automaticamente

### Fixed
- **Parsing ricevute SDI**
  - I file di servizio che accompagnano le PEC e gli allegati SDI danneggiati non vengono più archiviati come "non classificati"
  - Lette anche le email allegate dentro altre email (come fanno Aruba e Legalmail)
  - Whitelist esplicita dei 7 tipi di ricevuta SDI

## [1.4.0] - 2026-09-30

### Added
- **Dashboard Bitcoin**
  - Vista dedicata con toggle Dashboard/Bitcoin
  - 4 card Incassi Bitcoin
    - Riepilogo per anno
    - Rate con TXID
    - Quadro RW
    - Valore attuale con grafico andamento cambio EUR/BTC
  - **Card "Valore BTC di mercato"**
    - Prezzo attuale
    - Variazione 24h
    - Andamento ultimi 30 giorni
  - Card riordinabili con trascinamento (ordine salvato nel browser), sia in Dashboard che in Bitcoin
- **Importa storico da ZIP**
  - Archivio ZIP del portale Fatture e Corrispettivi (o SDI) caricabile così com'è, con anteprima dei file riconosciuti (fatture e ricevute SDI) e import dei soli file scelti
- **Fatture: blocco data nel futuro**
  - La data di emissione nel futuro viene bloccata prima della generazione/invio XML, con avviso preciso sul rifiuto SDI 00403
- **PEC guidata**
  - In Impostazioni > PEC
  - Gestori preconfigurati (Aruba, Poste, InfoCert, Namirial) che compilano server/porte, con avviso sulla password dedicata quando serve
  - "Prova connessione": controlla invio/ricezione passo per passo, senza inviare nulla, con messaggi chiari sugli errori (utile anche per debug di timeout/DNS)
  - "PEC di prova allo SDI": invia una PEC vuota (con conferma) e mostra la risposta di cortesia, senza toccare le ricevute
- **Dati di pagamento in fattura**
  - IBAN, modalità pagamento e scadenza dichiarati in XML (FatturaPA)
  - IBAN e giorni scadenza predefiniti in Impostazioni, sovrascrivibili per cliente
  - IBAN validato via IBAN check digit
  - Fattura PDF: riquadro «Dati per il pagamento» con IBAN e/o indirizzo Bitcoin, scadenza e mini QR (bonifico EPC o bitcoin:) in tutti i template fattura
  - Bitcoin selezionabile come modalità di pagamento (con indirizzo SegWit visualizzato)

### Fixed
- **Wizard Impostazioni**
  - Ordine step corretto (Tariffa & fiscali prima di Clienti)
  - Passo Login nel wizard: ora si salva da solo, senza dover premere un pulsante prima di andare avanti
  - Sottotitoli mancanti nei vari passo del wizard

## [1.3.0] - 2026-09-25

### Added
- **Incasso fatture in Bitcoin**
  - Una rata può essere registrata come incasso BTC (datio in solutum) invece che a bonifico
  - TXID, cambio EUR/BTC applicato (fonte e ora) e indirizzo di destinazione registrati
  - Dati pronti per controllo fiscale
  - Importo in EUR sempre calcolato dal cambio dichiarato
  - Dicitura opzionale in fattura per i clienti abilitati
  - Lettura opzionale dati transazione da mempool.space e cambio storico da CoinGecko
  - Colonne dedicate nell'export per il commercialista

## [1.2.0] - 2026-09-18

### Added
- **Pagamenti parziali/a rate**
  - Una fattura può essere incassata in più rate con date e importi diversi
  - Residuo, stato (aperta/parziale/pagata) e storico pagamenti visibili in dashboard e nella fattura
  - Possibilità di eliminare un pagamento registrato
  - Export per il commercialista e calcolo cassa forfettario tengono conto della singola rata

### Fixed
- **Altre correzioni**
  - Rigenerando una fattura (es. dopo modifica ore/importo) la scadenza di pagamento impostata in precedenza non viene più persa
  - Colonna data spezzata su più righe nelle tabelle (es. importazione storico pagamenti da CSV bancario)

### Changed
- **Pagamenti fatture**
  - L'abbinamento CSV↔fattura è sempre un suggerimento da confermare a mano scegliendo fattura e cliente da un menu, mai un'associazione automatica
    - Evita di assegnare per errore la data di incasso alla fattura sbagliata quando più fatture hanno lo stesso importo

## [1.1.0] - 2026-09-16

### Added
- **Dashboard forfettario: principio di cassa**
  - Calcolo fatturato/soglia/imposta stimata anche per principio di cassa (anno di incasso, non di emissione)
  - Avviso fatture a cavallo d'anno con inserimento manuale della data di incasso
- **Export CSV per il commercialista**
  - Elenco fatture e riepilogo aggiornati per criterio di cassa (fatture incassate nell'anno, ricavi/imposta/soglia per cassa)
  - Criterio per competenza rimane già presente

### Changed
- **Sidebar**
  - Icona a freccia per le voci di menu con sottovoci apribili (Impostazioni, Importa storico)

## [1.0.0] - 2026-09-04

Prima release pubblica.

### Added
- **Timesheet**
  - Griglia giornaliera multi-cliente con formattazione live del tempo e copia/incolla riga
  - Export CSV per VMS
  - Export PDF
- **Fatturazione FatturaPA**
  - Generazione da timesheet (ore × tariffa) o a importo libero
  - Invio via PEC al Sistema di Interscambio con polling automatico ricevute SDI
  - Notifica desktop per ricevute SDI
  - Invio email al cliente via `mailto` con allegato PDF reale
- **Dashboard forfettario**
  - Ricavi cumulati, soglia annua, previsione imposta sostitutiva e acconto anno successivo
  - Andamento mensile e fatture da incassare
  - Prossime scadenze fiscali calcolate localmente, con verifica periodica proroghe via AI
- **Gestione pagamenti e versamenti**
  - Sezione "Versamenti F24"
    - Registrazione manuale
    - Confronto con imposta stimata
    - Import da Cassetto Fiscale
    - Export CSV per anno
  - Sezione "Pagamenti fatture"
    - Riconoscimento automatico incasso da CSV movimenti bancari
    - Abbinamento per importo
- **Export dati**
  - CSV "per il commercialista": elenco fatture emesse nell'anno più riepilogo ricavi/imposta/soglia
- **Import storico**
  - Timesheet pregressi (.xls/.xlsx) e fatture già emesse (XML FatturaPA)
  - Selezione singola o intera cartella
- **Template di stampa**
  - Personalizzabili per Timesheet e Fattura Pro-Forma, selezionabili per singolo cliente
  - Anteprima a griglia
- **Backup e ripristino**
  - Backup e restore cifrato
  - Backup automatico programmabile
  - Percorso cartella dati configurabile (Dropbox/iCloud/OneDrive)
- **Autenticazione e sicurezza**
  - Login opzionale con Google OAuth con whitelist multi-email
  - Dark mode
  - Aggiornamento app da UI con un click (download, build, riavvio)
- **Intelligenza artificiale**
  - Aggiornamento codici ATECO assistito da AI (Gemini)
  - Se la quota di Gemini è esaurita si passa a Claude o Groq
- **Promemoria desktop**
  - Fine mese per timesheet
  - Fattura scartata da SDI non ancora reinviata (rischio sanzione dopo 5 giorni)
- **Conformità normativa**
  - Blocco rigenerazione fattura già accettata dallo SDI (va corretta con nota di variazione)
  - **Pagina "Privacy e trattamento dati"**
    - Titolare del trattamento
    - Dati trattati
    - Comunicazione a terzi (SDI, PEC, Google, AI)
    - Conservazione
    - Sicurezza
    - Diritti dell'interessato
- **Installazione**
  - Script multi-piattaforma (macOS `launchd`, Windows Task Scheduler), avvio path-indipendente

### Security
- **Credenziali**
  - Credenziali sensibili (password PEC/backup, client secret Google OAuth, API key AI) salvate nel Keychain del sistema operativo, mai in chiaro su file
- **Libreria di lettura file Excel per l'import storico aggiornata**
  - Risolta vulnerabilità denial of service
  - Risolta vulnerabilità prototype pollution
- **Validazioni e controlli**
  - Validazione campi configurazione (P.IVA, PEC, codice destinatario SDI)
  - Controllo integrità numerazione fatture (sequenza unica, obbligo di legge, condivisa correttamente tra più clienti)

# Known Issues

Confidence: 🟢 confermato da codice · 🟡 inferito · 🔴 ipotesi

Limiti e incoerenze osservati. Solo documentazione: nulla qui viene corretto da questo workspace.

## Classificazione ricevute SDI: nomi delle radici XML da confermare

**Priorità: Bassa.**

- 🟢 IMAP e import ZIP usano la stessa mappa «radice XML ⇒ tipo» (`RADICE_RICEVUTA` in `importZipService.js`) e lo stesso estrattore (`radiceXml`).
- 🟢 Le email SDI annidano email dentro email (`.eml` o content-type `message/rfc822`): l'estrazione scende fino a 10 livelli.
- 🟡 La radice della notifica di scarto compare come `RicevutaScarto` in una ricevuta reale e `NotificaScarto` nella mappa: entrambe sono accettate. Gli altri nomi vanno confermati sugli XSD ufficiali SDI.
- 🟡 Gli allegati `.xml.p7m` (firmati) non vengono letti: il filtro IMAP tiene solo i `.xml`. Se una ricevuta arriva firmata, finisce solo nel log come «senza XML tra gli allegati».

## Fatture ricevute via PEC: non archiviate

**Priorità: Media.**

- 🟢 Il SDI consegna le fatture d'acquisto dalla stessa casella `@pec.fatturapa.it`. Passano quindi dal filtro IMAP di `controllaRicevuteSdi`, che le tratta così:
  - il file fattura `.xml`, radice `FatturaElettronica`, viene scartato come «non-riconosciuto», con chiamata AI E-AI.2 se autorizzata;
  - il file fattura `.xml.p7m` viene riconosciuto dal nome ma non letto: il filtro di lettura tiene solo gli allegati `.xml`;
  - il file metadati `_MT_` viene scartato come metadato di trasporto.
- 🟢 Un'email con una fattura ricevuta (`.xml` con radice `FatturaElettronica` o `.xml.p7m`) viene segnata `\Seen` e il suo `Message-ID` è registrato in `fattureRicevutePec.json` (cartella dati, non versionata).
  - Se la stessa email torna non letta, viene segnata `\Seen` senza rielaborarla.
- 🟢 La fattura resta non archiviata nell'app: nel file c'è solo oggetto, nomi degli allegati e data. L'archiviazione è il tema di K5.
- 🟡 Segnate come lette nel client di posta, le fatture d'acquisto non saltano più all'occhio.
- 🟢 Il polling automatico parte solo se c'è una fattura emessa nelle ultime 72 ore ancora senza esito (`inAttesaRispostaRecente`). Le fatture ricevute vengono quindi lette solo per coincidenza o col controllo manuale.

## Acconti INPS stimati, non letti dai versamenti

🟢 In `stimaVersamentiService.js` gli acconti INPS sono stimati (80% del reddito dell'anno N con l'aliquota N+1, `accontoInpsAnnoSuccessivo`) senza poter leggere quanto è stato versato davvero, perché i versamenti INPS non hanno codice tributo distinguibile. L'app emette un avviso nel risultato.

## Solo la gestione separata è calcolata

🟢 Artigiani/commercianti e casse professionali non hanno calcolo: le righe INPS del piano sono omesse con avviso, mentre il calendario mostra comunque le rate fisse artigiani/commercianti. Vedi FP-007.

## Numeri fattura storici con sezionale

**Priorità: Media.**

- 🟢 Nei numeri composti il progressivo è il primo gruppo di cifre che non sia l'anno, ignorando un sezionale «lettera + cifra» a sé stante come `S1` (`progressivoNumero` in `lib/numeroFattura.js`).
- 🟢 Altri sezionali con cifre, messi prima del progressivo, vengono letti al suo posto, quindi con uno storico di questo tipo va controllato il numero proposto:
  - sole cifre: in `2/12` vale 2
  - più lettere o più cifre: in `PA2/12` vale 2, in `S10/12` vale 10
- 🟢 Un progressivo di una cifra preceduto da una sola lettera e seguito da un altro numero viene scambiato per sezionale: in `A9/1` vale 1.

## Dati dei vecchi import XML senza zeri iniziali

**Priorità: Bassa.**

- 🟢 L'import XML conserva numeri, progressivo di invio, CAP e partita IVA come scritti nel file. I dati salvati dagli import precedenti, che li leggevano come numeri, non vengono migrati da soli.
- 🟢 Ricaricando lo stesso XML tornano gli zeri di numero, progressivo di invio, CAP e partita IVA del cliente.
- 🟡 Senza reimport:
  - le ricevute SDI di una fattura con il progressivo senza zeri non vengono abbinate (la fattura risulta comunque accettata perché storica)
  - CAP e partita IVA senza zeri bloccano il controllo FatturaPA finché non vengono corretti

## Import ZIP: stato SDI

**Priorità: Bassa.**

- 🟢 Con la partita IVA condivisa da due clienti e nessun cliente scelto, l'anteprima segnala «numero già presente» anche per il reimport (`segnalaNumeriDuplicati`).
- 🟢 Una fattura con invii già registrati dall'app non diventa accettata con il reimport: vale l'esito reale.
  - 🟡 Le ricevute contenute nello ZIP aggiornano lo stato solo se la cartella archivio SDI è configurata.

## Archivio condiviso con versioni non aggiornate

**Priorità: Media.**

- 🟡 Se l'archivio cloud contiene numeri composti (per esempio `12/2025`), un'installazione con una versione che non li gestisce blocca l'emissione e può scrivere una chiave `NaN` nel registro di numerazione.
- 🟢 La versione corrente scarta quella chiave alla lettura del registro.
- Rimedio: aggiornare tutte le installazioni che condividono l'archivio.

## Provider AI da riga di comando: accesso non verificato

**Priorità: Media.**

- 🟢 `agy` e `gh` ricevono solo le variabili d'ambiente elencate in `lib/ambienteCli.js`.
- 🟡 L'accesso reale con queste sole variabili non è stato provato.
- 🟢 Le variabili per l'accesso con chiave API o Vertex (per esempio `GOOGLE_API_KEY`) non vengono passate.
- 🟢 La cartella di lavoro vuota non è un isolamento: gli strumenti possono leggere percorsi assoluti.

## Copertura test incompleta

- 🟢 Il backend ha 85 file `*.test.js` (servizi, lib e flussi utente), ma restano senza test dedicato: `mailService`, `reminderService`, `sdiScartoReminderService`, `scartoSuggerimenti`, `templateService`, `updateService`, `vmsTimesheetExporter`, `geminiAtecoService`, `lib/auth`, `lib/jsonStore`, `lib/logger`.
- 🟢 I test dedicati di `configService` coprono solo la configurazione cripto e il percorso dati.
- 🟢 Le spiegazioni AI delle regole fiscali non hanno test di flusso: si prova solo il rifiuto quando non c'è nulla da spiegare.
- 🟢 Il frontend ha test unitari su sei composable e sui vecchi indirizzi del router, più 21 file di simulazione utente nel browser (`frontend/e2e/`); i componenti non hanno test unitari.

## Regole cripto 2026: limiti

- 🟡 Gli acconti IVCA 1728/1729 (40%/60%) seguono la regola IRPEF, non confermata da una fonte specifica.
- 🟢 Il calcolo applica solo il 33%: l'aliquota del 26% per i token di moneta elettronica in euro (L. 207/2024 art. 1 c. 24) non è gestita.
- 🟡 Dal 2027 si applica il nuovo testo unico delle imposte sui redditi (D.Lgs. 117/2026): servono le regole 2027 con i nuovi riferimenti.

## Accessibilità minima

- 🟢 `aria-*`/`role=` presenti in 34 file Vue su 68.
- 🟢 `alt` solo sull'anteprima del logo.
- 🟢 Nessun audit dedicato.

---

## Review Checklist

- **Completeness:** non è una caccia ai bug esaustiva, solo limiti confermati leggendo il codice.
- **Accuracy:** ogni voce verificata su `forfettarioService.js`, `stimaVersamentiService.js`, `regole/2026.json` e sui file di test (2026-10-19). Numerazione, import XML e ZIP, ambiente delle CLI verificati su `numeroFattura.js`, `xmlInvoiceImporter.js`, `importZipService.js`, `fatturaPaXmlValidator.js` e `ambienteCli.js` (2026-11-28). Classificazione ricevute e ciclo IMAP verificati su `importZipService.js`, `importRoutes.js` e `sdiRicevuteService.js` (2026-10-21).
- **Consistency:** coerente con `FEATURE_PROPOSALS.md` e `ARCHITECTURE.md`.
- **TODO:** rileggere dopo ogni feature che tocca il calcolo fiscale.
- **Missing information:** nessuna storia di incidenti in produzione.
- **Open questions:**
  - Quali limiti vale la pena correggere è una decisione di prodotto.
  - Nomi esatti delle radici XML SDI da confermare sugli XSD ufficiali.
- **Confidence level:** 🟢.

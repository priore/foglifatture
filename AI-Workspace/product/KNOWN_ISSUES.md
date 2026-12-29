# Known Issues

Confidence: 🟢 confermato da codice · 🟡 inferito · 🔴 ipotesi

Solo problemi ancora aperti: comportamenti sbagliati, mancanze o dubbi da sciogliere. Le voci risolte, le scelte già fatte e i comportamenti voluti non stanno qui. Le funzioni nuove stanno in `FEATURE_PROPOSALS.md`.

## Regole 2027: valori in attesa di pubblicazione ufficiale

**Priorità: Alta.** L'app li segna come provvisori (`daConfermare` in `regole/2027.json`).

- 🟢 Aliquote e massimale INPS 2027: la circolare non è uscita. Valgono i valori 2026.
- 🟡 Limiti di reddito per l'imposta (100.000 e 115.000 euro nel disegno di legge di bilancio): non ancora in Gazzetta Ufficiale. L'app ha una sola coppia di soglie per imposta e IVA: se la legge li conferma, vanno separate.
- 🟢 Righi del modello Redditi PF 2027: il modello non è uscito. Valgono quelli del modello precedente.

## F24: importi e registrazione

**Priorità: Media.**

- 🟢 «Versato (senza INPS)» conta anche i versamenti cripto e gli altri codici, confrontati con la sola imposta sostitutiva.
- 🟢 La reimportazione dal Cassetto Fiscale sostituisce il versamento con stessa data e importo: codice e anno di riferimento si perdono (`importaVersamenti`).
- 🟢 Un versamento registrato senza anno di riferimento non si può modificare: va eliminato e reinserito.
- 🟢 Il quadro RR del prospetto può mostrare un credito (`RR8`) calcolato su acconti stimati.
- 🟡 Un acconto pagato con compensazione e letto dal Cassetto Fiscale risulta registrato solo per il saldo netto.
- 🟡 La regola dei 10 giorni per compensare il credito INPS non è calcolata.

## Crediti F24: colonna «Dal» vuota invece di «subito»

**Priorità: Bassa.**

- 🟢 Un credito inserito senza data salva una stringa vuota; la tabella mostra «subito» solo per il valore mancante (`creditiService.aggiungiCredito`, `F24Situazione.vue`).

## Bollo e Intrastat

**Priorità: Bassa.**

- 🟢 Il trimestre del bollo segue la data della fattura, non quella di consegna allo SDI.
- 🟢 Se il totale del trimestre scende sotto il pagato (fattura eliminata dopo il versamento), l'eccedenza non è segnalata.
- 🟢 L'Intrastat mensile (oltre 50.000 euro) non è gestito.

## Imposta sul valore delle cripto-attività

**Priorità: Bassa.**

- 🟢 `lottiBtcService.js` azzera l'imposta lorda sotto 12 euro, mentre la soglia di 12 euro vale sul saldo.
- 🟡 Base e riparto (40% e 60%) degli acconti non hanno un testo di legge esplicito; la soglia di 52 euro è scritta solo nelle istruzioni.

## Cripto-attività: aliquota del 26% non calcolata

**Priorità: Bassa.**

- 🟢 Il calcolo applica solo il 33%: l'aliquota del 26% per i token di moneta elettronica in euro (L. 207/2024 art. 1 c. 24) non è gestita.

## Promemoria di scarto: termine di 5 giorni

**Priorità: Bassa.**

- 🟢 La data della ricevuta è quella del file in archivio, non quella scritta nella ricevuta (`listaRicevuteArchivio`).
- 🟡 I festivi non sono considerati: manca una fonte ufficiale che dica se contano.

## Fatture: PDF esteri, errori XML, numeri storici

**Priorità: Media.**

- 🟢 L'XML riporta le causali per i clienti esteri. I modelli PDF le riportano solo per le fatture in natura N2.1 con data dal 2027 (`useTemplateData.js`).
- 🟡 Gli errori di validazione sul download dell'XML compaiono come JSON in una nuova scheda.
- 🟢 Con uno storico che ha un sezionale con cifre prima del progressivo, il numero proposto può essere sbagliato: in `2/12` vale 2, in `PA2/12` vale 2, in `A9/1` vale 1 (`progressivoNumero`).

## Numero duplicato (scarto 00404): il numero non si può cambiare

**Priorità: Media (decisione di prodotto).**

- 🟢 Rigenerare riusa lo stesso numero e nessuna schermata permette di cambiarlo: a schermo c'è solo il suggerimento di rivolgersi al commercialista.

## Ricevute e fatture via PEC

**Priorità: Media.**

- 🟡 L'attestazione di mancato recapito (AT) arriva come `.zip`: l'app non la apre, non la archivia e segna la mail come letta.
- 🟢 Le fatture d'acquisto arrivate via PEC sono riconosciute ma non archiviate; il file `.xml.p7m` è riconosciuto dal nome e non letto.
- 🟢 Il controllo automatico parte solo con una fattura emessa nelle ultime 72 ore ancora senza esito: l'avviso di una fattura d'acquisto arriva solo in quel caso o col controllo manuale.

## Import ZIP

**Priorità: Bassa.**

- 🟢 Senza cartella archivio, la casella disattivata di una ricevuta ha lo stesso aspetto di una casella non spuntata.
- 🟢 Con la partita IVA condivisa da due clienti e nessun cliente scelto, l'anteprima segnala «numero già presente» anche per il reimport (`segnalaNumeriDuplicati`).

## Dati dei vecchi import XML senza zeri iniziali

**Priorità: Bassa.**

- 🟢 I dati salvati dagli import precedenti non vengono corretti da soli: serve ricaricare lo stesso file XML.
- 🟡 Senza reimport le ricevute SDI non si abbinano a un progressivo senza zeri, e CAP o partita IVA senza zeri bloccano il controllo FatturaPA.

## Archivio condiviso con versioni non aggiornate

**Priorità: Media.**

- 🟡 Se l'archivio contiene numeri composti (per esempio `12/2025`), una versione che non li gestisce blocca l'emissione. Rimedio: aggiornare tutte le installazioni che lo condividono.

## Scrittura dei file dati non atomica

**Priorità: Media.**

- 🟢 `writeJson` scrive direttamente sul file di destinazione (`lib/jsonStore.js`). Con scritture concorrenti da 2 MB: letture parziali e un file corrotto su 300.

## Assistente AI

**Priorità: Media.**

- 🟢 Se il salvataggio della spunta di consenso fallisce, la spunta resta visibile ma il consenso non è salvato (`StepAI.vue`, `salvaAutorizzazione`).
- 🟢 Con i provider da riga di comando (`agy`, `gh`):
  - il testo della richiesta è visibile nell'elenco dei processi del computer mentre il comando gira (`aiRouterService.js`)
  - gli strumenti possono leggere file del computer fuori dalla cartella di lavoro
  - l'accesso con chiave API o Vertex (per esempio `GOOGLE_API_KEY`) non è supportato
  - 🟡 l'accesso reale con le sole variabili consentite non è stato provato
- 🟡 Il piano gratuito di Gemini nello Spazio economico europeo può non essere ammesso dai termini di Google: da decidere.

## Testi a schermo da decidere

**Priorità: Bassa.**

- 🟡 Nel Quadro RW le etichette usano «Prezzo»: «Prezzo EUR/BTC al 31/12» e «Prezzo non salvato».

## Test e accessibilità

**Priorità: Bassa.**

- 🟢 Senza test dedicato: `mailService`, `reminderService`, `templateService`, `updateService`, `vmsTimesheetExporter`, `geminiAtecoService`, `lib/logger`, parte di `configService`, le spiegazioni AI delle regole fiscali.
- 🟢 I componenti Vue non hanno test unitari, solo simulazioni nel browser.
- 🟢 `aria-*`/`role=` presenti in 38 file Vue su 70; nessun audit di accessibilità dedicato.

---

## Review Checklist

- **Completeness:** non è una caccia ai bug esaustiva, solo limiti trovati leggendo il codice.
- **Accuracy:** voci ricontrollate sul codice (2026-12-29); quelle 🟡 restano dedotte, non provate.
- **Consistency:** coerente con `FEATURE_PROPOSALS.md` e `ARCHITECTURE.md`.
- **TODO:** togliere ogni voce nello stesso lavoro che la risolve.
- **Missing information:** nessuna storia di incidenti in produzione.
- **Open questions:** quali limiti correggere è una decisione di prodotto.
- **Confidence level:** 🟢.

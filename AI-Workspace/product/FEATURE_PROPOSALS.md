# Feature Proposals

Confidence: 🟢 confermato da codice · 🟡 inferito · 🔴 ipotesi

Backlog numerato delle proposte **ancora da realizzare**. Il numero è stabile e non si riusa mai: i buchi nella numerazione sono voci già implementate e rimosse da questo file (la storia sta in `CHANGELOG.md` alla radice e in `git log`).

Quando una proposta viene implementata, rimuovere la voce da qui come ultimo passo del lavoro.

Stati: 💡 proposta · 🔍 in analisi (piano interno di dettaglio) · 🚧 in corso · ❌ scartato

---

## FP-005 — Simulatore del fatturato residuo

**Stato:** 💡 proposta · **Impatto:** Alto · **Sforzo:** M

🟡 La dashboard dice dove sei, non quanto puoi ancora fatturare prima di cambiare scenario fiscale. I dati ci sono già in `calcolaDashboardForfettario`: ricavi cumulati (competenza e cassa), coefficiente, aliquota, soglie, INPS. Manca l'inversione del calcolo:
- dato un obiettivo di fatturato, che imposta e che contributi ne derivano
- dato il margine, quanto manca alla soglia

🟡 Solo calcolo su dati esistenti più una vista, nessuna persistenza. È la domanda tipica degli ultimi mesi dell'anno, quando si decide se accettare un ultimo incarico.

**Il test va scritto prima della UI**: la funzione produce numeri su cui l'utente prende decisioni fiscali e un errore è silenzioso. Pattern `node --test` come `forfettarioService.test.js`.

**Riferimenti:** `backend/src/services/forfettarioService.js:183` (`calcolaDashboardForfettario`), `forfettarioService.test.js`, `frontend/src/views/DashboardView.vue`
**Piano di dettaglio:** — (da redigere quando passa a 🔍)

---

## FP-007 — Supporto alle altre gestioni previdenziali

**Stato:** 🔍 parte 1 (filtro rate fisse nel calendario) ✅ 2026-11-10; parte 2 (calcolo altre gestioni) 💡 proposta · **Impatto:** Medio · **Sforzo:** M

🟢 Oggi il calcolo INPS copre solo la gestione separata: `stimaVersamentiService.js` produce righe INPS solo se `config.forfettario.gestionePrevidenziale === 'gestioneSeparata'` e altrimenti emette l'avviso «Gestione previdenziale non configurata: righe INPS non incluse». `altraCoperturaPrevidenziale` riduce l'aliquota della gestione separata, non è un'altra gestione.

🟢 `scadenzeFiscaliService.js` (`scadenzeBaseAnno`, righe 91-100) mostra comunque le rate fisse artigiani/commercianti nel calendario, anche a chi non ne è soggetto: `gestionePrevidenziale` permetterebbe di filtrarle, beneficio immediato senza alcun calcolo nuovo.

🟡 Per artigiani e commercianti il minimale è già recuperato via AI: serve applicarlo più la percentuale sull'eccedenza. Per le casse professionali (Inarcassa, ENPAM, Cassa Forense…) le regole variano da cassa a cassa e non sono generalizzabili: la via ragionevole è un importo annuo configurato a mano, non un calcolo automatico che darebbe un numero sbagliato con l'aria di essere giusto.

**Perché non è urgente**: l'utente corrente è in gestione separata. Serve se l'app viene usata da qualcun altro o se la posizione previdenziale cambia.

**Riferimenti:** `backend/src/services/stimaVersamentiService.js`, `backend/src/services/scadenzeFiscaliService.js:91-100`, `backend/src/services/configService.js` (`forfettario.gestionePrevidenziale`), `backend/src/services/forfettarioService.js`
**Piano di dettaglio:** — (da redigere quando passa a 🔍)

---

## FP-009 — Creare ed eliminare F24 dalla dashboard

**Stato:** 💡 proposta · **Impatto:** Medio · **Sforzo:** M

🟢 Le rotte `POST /f24` e `DELETE /f24/:id` esistono ma il frontend non le usa: nel tab F24 della dashboard non c'è modo di creare o eliminare un F24, solo di registrare versamenti e crediti.
- decisione di prodotto: è una scelta voluta (F24 solo stimati) o una mancanza

**Riferimenti:** `frontend/src/views/DashboardView.vue`, `frontend/src/views/VersamentiF24View.vue`, `backend/src/routes/forfettarioRoutes.js`

---

## FP-010 — Valori di mercato nei movimenti Bitcoin

**Stato:** 💡 proposta · **Impatto:** Basso · **Sforzo:** S

🟢 `GET /api/forfettario/btc/movimenti` non restituisce `valoriMercato`, che stanno in `btc/rw`. Chi consuma solo i movimenti deve fare una seconda chiamata.
- decidere se unificare le due risposte o lasciare la separazione

**Riferimenti:** `backend/src/routes/forfettarioRoutes.js`

---

## FP-037 — Rimborsi spese di trasferta analitici fuori da compensi e soglie

**Stato:** 💡 proposta · **Impatto:** Medio · **Sforzo:** M

🟡 Gestire in fattura i rimborsi analitici di viaggio, vitto e alloggio, senza contarli come compenso.
- riga fattura «spesa anticipata» con importo, descrizione e dichiarazione che il pagamento è tracciato e documentato (l'app raccoglie l'attestazione, non può verificare il pagamento)
- pagamento in contanti di vitto, alloggio, viaggio e trasporto pubblico non di linea: la riga resta compenso, con avviso
- righe escluse da cumulato per la soglia, coefficiente, base INPS e imposta
- 🔴 esposizione nell'XML FatturaPA (Natura IVA, riga separata dall'imponibile): da verificare su fonte ufficiale
- 🔴 effetto sul bollo e sulla soglia di 77,47 €: da verificare
- 🔴 spese sostenute all'estero: da verificare
- 🟡 prima di implementare: aggiungere al registro delle fonti la risposta AdE 213/2026 e il D.Lgs. 117/2026 (nuovo TUIR, dal 2027)

**Riferimenti:** `backend/src/services/invoiceService.js`, `backend/src/services/fatturaPaXmlGenerator.js`, `backend/src/services/forfettarioService.js`

---

## FP-038 — Soglia forfettario a 100.000 € dal 2027

**Stato:** 💡 proposta · **Impatto:** Alto · **Sforzo:** M

🟡 Da realizzare a legge approvata, non prima: il DDL di Bilancio 2027 (C. 3174-bis) non è ancora legge.
- nuovo pacchetto `regole/2027.json` con soglia di 100.000 € per le imposte dirette e 85.000 € per l'IVA
- avvisi di dashboard e di generazione fattura con le due soglie distinte
- 🔴 da verificare sul testo articolato: decorrenza, eventuale effetto sul 2026, trattamento IVA oltre 85.000 €, soglia di uscita immediata, limite di reddito da lavoro dipendente
- 🟡 prima di qualsiasi modifica: leggere il testo articolato su camera.it e ripetere il controllo normativo

**Riferimenti:** `backend/src/data/regole/2026.json`, `backend/src/services/forfettarioService.js`

---

## Review Checklist

- **Completeness:** solo le proposte non ancora implementate. Le voci realizzate sono state rimosse, la numerazione resta stabile.
- **Accuracy:** ogni riferimento `file:riga` verificato sul codice il 2026-10-13.
- **Consistency:** numerazione stabile, nessuna dipendenza aperta tra le voci rimaste.
- **TODO:** rileggere FP-007 quando cambiano le aliquote o le gestioni INPS dell'anno (fonte da versionare in `regole/<anno>.json`).
- **Missing information:** le stime di Impatto e Sforzo non sono validate con un prototipo o con l'utente finale.
- **Open questions:** se e quando FP-004 passa a 🔍 è una decisione di prodotto.
- **Confidence level:** misto 🟢/🟡/🔴, taggato per singola affermazione.

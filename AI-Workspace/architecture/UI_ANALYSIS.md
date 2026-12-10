# UI Analysis

Confidence: 🟢 confermato da codice · 🟡 inferito · 🔴 ipotesi

## Routing (`frontend/src/router/index.js`)

🟢 `createWebHistory()`, tabella piatta, nessuna guard:
- `/` → redirect a `/dashboard`
- `/dashboard` → `DashboardView`
- `/timesheet` → `TimesheetView`
- `/fattura` → `FatturaView`
- `/versamenti-f24` → `VersamentiF24View`
- `/bitcoin` → `BitcoinView`
- `/clienti` → `ClientiView`
- `/pec-cronologia` → `CronologiaPecView`
- `/importa-storico` → `ImportaStoricoView`
- `/impostazioni` → `ImpostazioniView`
- `/impostazioni/pec-cronologia` → redirect a `/pec-cronologia`
- `/privacy` → `PrivacyView`

## Viste

🟢 **DashboardView.vue** — una sola vista, senza tab.
- Riepilogo e stime, card «Per iniziare», due righe di sintesi («F24 · prossima scadenza», «Bitcoin · incassato nell'anno») con «Apri»
- Card su griglia riordinabile (drag, `aria-label="Sposta card"`): Da fare, fatture da incassare, soglie, accantonamento, scadenze fiscali, composizione, andamento
- Negli schermi stretti (`capacita.avvisiInTesta`) «Per iniziare» e «Da fare» stanno in testa, fuori dalla griglia
- I vecchi `?tab=bitcoin|f24|regole|ai` sono reindirizzati da `router/vecchiIndirizzi.js`
- Mostra anche `UpdateModal` quando `useUpdateCheck` rileva una versione nuova

🟢 **TimesheetView.vue** — editor mensile per il cliente attivo (`ClienteSwitcher`, `MonthSwitcher`, `TimesheetGrid`), anteprima/stampa da template (`TemplateStampa`), export CSV per portali VMS, invio al cliente.

🟢 **FatturaView.vue** — pro-forma da timesheet o importo libero, avviso soglia prima dell'emissione, dati di pagamento, rivalsa, valuta, incasso BTC con recupero dati da mempool.space e cambio storico, generazione XML, invio PEC, ricevute SDI, anteprima da template.
- Il selettore cliente include i disattivati che hanno fatture, segnati «(disattivato)»; per loro si lavora solo sulle fatture esistenti.
- Se l'elenco documenti non si legge, compaiono tutti i disattivati.

🟢 **BitcoinView.vue** — selettore anno, `BtcSituazione` (valore di mercato, BTC detenuti, valore attuale, riepilogo incassi, plusvalenze, quadro RW con prezzo EUR/BTC al 31/12, rate incassate), poi le card `BtcRegistro` (movimenti con colonna «Tipo» per origine, ingresso e uscita manuali, anteprima plusvalenza prima di salvare, eliminazione), `BtcImport` (proposte da confermare o scartare, controllo manuale, import da file con scelta provider, mapping AI per formati sconosciuti). Le modifiche a movimenti e proposte aggiornano le card di `BtcSituazione`.

🟢 **VersamentiF24View.vue** (titolo «F24») — riepilogo imposta/versato, `F24Situazione` (versamenti stimati con rateizzazione e F24 precompilato, bollo trimestrale, crediti compensabili, prospetto dichiarazione), poi elenco versamenti F24 registrati, inserimento manuale, import da testo del Cassetto Fiscale con anteprima, export.

🟢 **ClientiView.vue** — gestione clienti: monta `StepClienti` (lista e form per cliente).

🟢 **CronologiaPecView.vue** — invii PEC e ricevute SDI aggregati su tutti i clienti (`api.cronologiaPec()`).

🟢 **ImportaStoricoView.vue** — cinque sezioni, selezionate da `?passo=N`: `Timesheet da Excel`, `Fattura da XML` (anche batch e ZIP del Cassetto Fiscale), `Pagamenti fatture` (CSV home banking), `Esporta backup`, `Ripristina backup`. Usa `FileDrop`.
- L'anteprima ZIP segnala i numeri già usati, tenendo conto del cliente scelto; analisi e import non si sovrappongono.

🟢 **ImpostazioniView.vue** — wizard a sette passi: `Fornitore`, `PEC`, `Percorso dati`, `Backup Automatico`, `Promemoria`, `Login`, `AI`. Il passo attivo vive in `?passo=N`. `Login`, `AI` e `Percorso dati` si salvano da sé (`PASSI_AUTOSALVANTI`), gli altri con il salvataggio generico.

🟢 **PrivacyView.vue** — informativa privacy.

## Navigazione e layout

🟢 `App.vue`: `.app-shell` con `AppSidebar` + `.main` con `<router-view />`.

🟢 `AppSidebar.vue`:

- in cima «Cerca» (⌘K / Ctrl+K) e «Assistente AI»
- **Lavoro del mese:** Dashboard forfettario (con il contatore di «Da fare»), Timesheet mensile, Fatture, Clienti
- **Fisco:** F24, Bitcoin, Cronologia PEC
- **Sistema:** Impostazioni, con le sotto-voci dei passi
- piede: nome del fornitore, toggle tema, link Privacy

🟢 Gli elenchi dei passi sono centralizzati in `wizardImpostazioniPassi.js` (`PASSI_IMPOSTAZIONI`, `PASSI_AUTOSALVANTI`, `DESCRIZIONI_PASSI`) e `wizardImportaStoricoPassi.js`, condivisi tra sidebar e viste.

## Impostazioni — dettaglio passi

- 🟢 **Fornitore** (`StepFornitore.vue`): tre schede `Anagrafica`, `Fiscale`, `Fatturazione` (bollo, dati di pagamento, wallet BTC e import automatico delle transazioni con avviso privacy, intervallo, conferme minime, URL provider). Sezione ATECO con aggiornamento via AI, sede INPS da elenco, flag `requisitiAliquotaRidotta` e `soggettoIsa`.
- 🟢 **PEC** (`StepPec.vue`): gestori preconfigurati, prova passo-passo, PEC di prova allo SDI.
- 🟢 **Percorso dati** (`StepPercorsoDati.vue`): spostamento fisico dei dati in altra cartella.
- 🟢 **Backup Automatico** (`StepBackup.vue`), **Promemoria** (`StepPromemoria.vue`, include notifiche desktop).
- 🟢 **Login** (`StepGoogleAuth.vue`): credenziali OAuth.
- 🟢 **AI** (`StepAI.vue`): schede Gemini, Copilot, Claude, Groq, LLM locale e pannello MCP (`StepMcp.vue`).

## Tema

🟢 Toggle manuale in `AppSidebar.vue`: scrive `data-theme` su `document.documentElement` e lo persiste in `localStorage['theme']`. `style.css` applica il dark con `@media (prefers-color-scheme: dark)` + `:root:not([data-theme="light"])` e con `:root[data-theme="dark"]`.

## Scoping per cliente

🟢 `ClienteSwitcher.vue`: dropdown custom (il valore selezionato deve poter andare a capo) con ricerca su `denominazione`. Usato da `TimesheetView` e `FatturaView`.
- In `TimesheetView` elenca i clienti attivi, esclusi quelli «solo fatture».
- In `FatturaView` anche i disattivati con fatture.

## Accessibilità

🟢 Minima: 71 occorrenze di `aria-*`/`role=` e una di `alt=` (`LogoUpload.vue`) in `frontend/src`, concentrate su card trascinabili, selettori e logo. Il resto usa la semantica HTML nativa.

---

## Review Checklist

- **Completeness:** routing, viste, navigazione, passi impostazioni, tema, scoping, accessibilità.
- **Accuracy:** verificato su `router/index.js`, viste, `AppSidebar.vue`, `wizardImpostazioniPassi.js` (2026-10-19).
- **Consistency:** nomi coerenti con `COMPONENT_LIBRARY.md`.
- **TODO:** nessuno.
- **Missing information:** regole di validazione campo per campo dei `Step*.vue`.
- **Open questions:** nessuna.
- **Confidence level:** 🟢.

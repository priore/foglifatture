# Component Library — As Implemented

Confidence: 🟢 confermato da codice · 🟡 inferito · 🔴 ipotesi

## Componenti (`frontend/src/components/`)

### Condivisi

| Componente | Percorso | Scopo | Props |
|---|---|---|---|
| AppSidebar | `common/AppSidebar.vue` | Navigazione, sotto-voci Impostazioni/Importa storico, toggle tema, link Privacy, versione | nessuna |
| NotaInfo | `common/NotaInfo.vue` | Nota di legge o di metodo dietro un pulsante «i» che si apre a richiesta | `titolo:String='Note'` (testo nello slot) |
| AiutoTermine | `common/AiutoTermine.vue` | «?» accanto a un termine tecnico: si apre al passaggio, al focus o al tocco; testo da `glossario.js` | `termine:String` (req, chiave del glossario) |
| RicercaGlobale | `common/RicercaGlobale.vue` | Ricerca globale ⌘K / Ctrl+K su pagine, passi di Impostazioni, clienti attivi e fatture (anche dei disattivati); montata in `App.vue` | nessuna (stato in `useRicerca`) |
| PannelloAi | `common/PannelloAi.vue` | Pannello laterale dell'assistente AI (ChatAi), aperto dalla voce di menu o da `?tab=ai`; montato in `App.vue` | nessuna (stato in `usePannelloAi`) |
| ClienteSwitcher | `common/ClienteSwitcher.vue` | Dropdown custom con ricerca per scegliere il cliente | `clienti:Array` (req, `[{id, denominazione}]`), `modelValue:String=null` |
| MonthSwitcher | `common/MonthSwitcher.vue` | Mese precedente/successivo e selettore mese/anno | `anno:Number` (req), `mese:Number` (req), `meseMinimo:String=null` |
| TemplateStampa | `common/TemplateStampa.vue` | Rende un template di stampa (fattura/timesheet) risolto da id in un iframe sandboxato, scalato su A4 | `templateId:String` (req), `dati:Object` (req), `adatta:Boolean=true` |
| FileDrop | `common/FileDrop.vue` | Dropzone per file (click o drag and drop), emette sempre un array di `File` | `accept:String=''`, `multiple:Boolean=false`, `directory:Boolean=false`, `label:String`, `disabled:Boolean=false` |
| DonutChart | `DonutChart.vue` | Grafico SVG ad anello con valore centrale | `fette:Array` (req, `[{valore, colore, etichetta}]`), `centroValore:String=''`, `centroLabel:String=''` |
| BarChart | `BarChart.vue` | Grafico a barre | `barre:Array` (req, `[{etichetta, valore}]`) |
| LineChart | `LineChart.vue` | Grafico a linee, anche in modalità sparkline | `punti:Array` (req, `[{etichetta, valore, valoreTesto}]`), `scalaRelativa:Boolean=false`, `sparkline:Boolean=false` |
| BtcRegistro | `BtcRegistro.vue` | Registro BTC: movimenti dell'anno con colonna «Tipo», form ingresso/uscita con anteprima plusvalenza, eliminazione; emette `cambiato` | `anno:Number` (req) |
| BtcImport | `BtcImport.vue` | Import BTC: stato polling, proposte (conferma/scarta/ripristina), import da file con mapping AI; emette `cambiato` | nessuna |
| BtcValoreLive | `BtcValoreLive.vue` | Card prezzo di 1 BTC e valore dei BTC detenuti (usa `useBtcLive`) | nessuna |
| BtcSituazione | `BtcSituazione.vue` | Card della situazione Bitcoin dell'anno (mercato, detenuti, plusvalenze, quadro RW, rate); montata in `BitcoinView`, espone `ricarica()` | nessuna |
| F24Situazione | `F24Situazione.vue` | Card F24 dell'anno (versamenti stimati, bollo, crediti, prospetto dichiarazione); montata in `VersamentiF24View`, espone `ricarica()` | nessuna |
| ChatAi | `ChatAi.vue` | Chat AI in sola lettura sui dati dell'app, con domande suggerite e consenso invio dati | nessuna |
| UpdateModal | `UpdateModal.vue` | Modale di aggiornamento app, emette `aggiorna` / `annulla` | `versioneLocale`, `versioneRemota`, `changelog:String`, `inCorso:Boolean` |

### Timesheet

| Componente | Percorso | Scopo | Props |
|---|---|---|---|
| TimesheetGrid | `timesheet/TimesheetGrid.vue` | Tabella editabile del mese (ore, note, stato per giorno) | `giorni:Array` (req) |

### Wizard e impostazioni (`wizard/`)

| Componente | Scopo | Props |
|---|---|---|
| StepFornitore | Anagrafica, fiscale, fatturazione (bollo, pagamento, wallet BTC) in tre schede | `modelValue` (`config.fornitore`), `forfettario`, `fatturazione`, `walletBtc`, `importBtc` (tutte req) |
| StepClienti | Elenco clienti: aggiunta, modifica, cancellazione logica | `modelValue:Array` (req) |
| StepCliente | Form di un singolo cliente, usato da `StepClienti` | `modelValue:Object` (req) |
| StepPec | Credenziali PEC, gestori preconfigurati, prove | `modelValue` (`config.pec`), `sdi` (`config.sdi`) |
| StepPercorsoDati | Spostamento della cartella dati | `modelValue` (`config.dati`) |
| StepBackup | Pianificazione backup automatico | `modelValue` (`config.backup`) |
| StepPromemoria | Promemoria fine mese e notifiche desktop | `modelValue` (`config.reminder`), `notifiche` (`config.notifiche`) |
| StepGoogleAuth | Credenziali OAuth Google | nessuna |
| StepAI | Contenitore delle schede provider AI e del pannello MCP | nessuna |
| StepGeminiAI / StepCopilotAI / StepLocaleLLM | Scheda provider (stato router, login, modello) | `routerDati:Object=null` |
| StepClaudeAI / StepGroqAI | Scheda provider con API key e modello | nessuna |
| StepMcp | Abilitazione server MCP, token, comandi pronti da incollare | nessuna |
| StepRegoleFiscali | Regole fiscali per anno: stato, differenze, conferma, proposte, fonti (montato da PassoRegoleFiscali, passo delle Impostazioni) | nessuna |
| TemplateGrid | Selettore template di stampa a griglia | `modelValue:String=null`, `tipo:String` (req, `fattura`/`timesheet`), `fallbackId:String` (req) |
| LogoUpload | Upload logo (v-model, data URL) | `modelValue:String=''`, `etichetta:String='Logo'` |

🟢 Tutti i componenti usano `<script setup>` con `defineProps`. 19 componenti dichiarano `<style scoped>` per il layout locale.

## Primitive globali (`frontend/src/style.css`)

- 🟢 **Bottoni**: `.btn` + modificatori `.btn-primary`, `.btn-ghost`, `.btn-blue`, `.btn-violet`, `.btn-amber`
- 🟢 **Card e riquadri**: `.card` con `.card-head` e `.card-body`, `.stat` per le tessere riepilogo
- 🟢 **Form**: `.form-grid`, `.field` (con `.field.full` per occupare l'intera riga), stati `.campo-non-valido` e `.nota-errore`, testo normativo `.note-legal`
- 🟢 **Tabelle**: `.data-table`
- 🟢 **Pill e badge**: `.pill`, `.pill-work`, `.pill-absence`, `.badge-mono`
- 🟢 **Modali**: `.modal-overlay` / `.modal-box` / `.modal-actions`, popup AI `.ai-overlay` / `.ai-popup`
- 🟢 **Layout**: `.app-shell`, `.sidebar`, `.main`, `.page-head`, `.nav` / `.nav-sub`

### Checkbox — `.checkbox-app`

🟢 Definita globalmente in `style.css`. Pattern obbligatorio per ogni checkbox: `input` e `label` separati, collegati da `id`/`for`, mai la label come wrapper.

```html
<div style="display:flex;align-items:center;gap:8px">
  <input id="my-flag" type="checkbox" v-model="obj.flag" class="checkbox-app">
  <label for="my-flag" style="margin:0">Testo della checkbox</label>
</div>
<small class="note-legal" style="margin-top:6px">Spiegazione normativa opzionale.</small>
```

- Larghezza e stile arrivano dalla classe: niente `style="width:auto"`.
- Due checkbox correlate sulla stessa riga vanno in un `div.field.full` con un `.checkbox-row` interno (griglia a 2 colonne, definita in `StepFornitore.vue`), ognuna in un `.field` figlio.
- La classe di span-riga è `.field.full`, non `.field-full`.

## Classi di impaginazione (`style.css`)

- 🟢 **Azioni di riga e di card:** i pulsanti colorati in `.card-body` (e `.btn-riga`) hanno la stessa larghezza minima; escluse le schede (`role="tab"`) e le frecce di `.selettore-mese`
- 🟢 **`.gruppo-pulsanti`:** più azioni affiancate, tutte larghe uguali, a capo se non ci stanno
- 🟢 **`.selettore-mese`:** radice di `MonthSwitcher`; negli schermi stretti sta su una riga
- 🟢 **`.form-grid` e `.riga-campi`:** colonne che si restringono, i campi restano nella card
- 🟢 **Schede dentro una card:** `role="tablist"` / `role="tab"` con `aria-selected`, così la larghezza non cambia con la selezione

## Composables (`frontend/src/composables/`)

- 🟢 `useScorciatoie.js` — `eseguiComando` (`sezione-1`…`sezione-6`, `salva`, `nuova-fattura`, `cerca`), `gestisciTasto` (Alt+cifra e ⌘S / Ctrl+S, solo browser desktop), `registraSalva` (la pagina che sa salvare), `collegaRouter`, `SEZIONI`, `POPUP` (selettore dei popup aperti, usato anche da `RicercaGlobale`)
- 🟢 `useDoppioClic.js` — `installaScartoDoppioClic`: scarta il secondo clic di un doppio clic su un popup già chiuso, che premerebbe la pagina sotto
- 🟢 `useRicerca.js` — `costruisciVoci`, `filtraVoci`, `eMac`, stato `ricercaAperta`; `usePannelloAi.js` — stato del pannello AI; `useMeseSelezionato.js`, `useStatoSdi.js` (`ricevutaAttuale`, `tappaPerStato`), `useDaFare.js`, `passiPerIniziare.js`
- 🟢 `useTimeCalculator.js` — `calcolaOreGiorno`, `calcolaTotaleMensile`, `decimaleAHHmm`, `STATI_ASSENZA`
- 🟢 `usePdfExport.js` — `esportaPdf`, `generaPdfBlob` (html2pdf.js, lato client)
- 🟢 `useTemplateRenderer.js` — `compilaTemplate` (Handlebars), `montaInIframe`
- 🟢 `useTemplateData.js` — `preparaDatiFattura`, `preparaDatiTimesheet`, `pagamentoDaConfig`: costruiscono il contesto dati dei template
- 🟢 `useValidazioneFiscale.js` — `pivaValida`, `codiceFiscaleValido`, `codiceSdiValido`, `pecValida`
- 🟢 `useMailto.js` — `inviaPdfEmail`: salva il PDF e apre il client di posta
- 🟢 `useMarkdown.js` — `renderMarkdown`: rendering minimale di testo AI e changelog
- 🟢 `useBtcLive.js` — `useBtcLive`: prezzo BTC/EUR (CoinGecko) e BTC detenuti, stato condiviso tra le card che lo usano, aggiornamento ogni 60 s
- 🟢 `useUpdateCheck.js` — polling stato aggiornamento ogni 10 minuti

---

## Review Checklist

- **Completeness:** tutti i componenti e le primitive in uso, con props.
- **Accuracy:** props lette da ogni `defineProps`; classi verificate su `style.css` (2026-10-19).
- **Consistency:** coerente con `UI_ANALYSIS.md` e `DESIGN_SYSTEM.md`.
- **TODO:** nessuno.
- **Missing information:** nessun catalogo interattivo (Storybook): catalogo derivato dalla lettura del sorgente.
- **Open questions:** nessuna.
- **Confidence level:** 🟢.

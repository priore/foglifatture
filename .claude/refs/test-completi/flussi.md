# Flow tests (full gate details)

Moved verbatim from `rules/test-completi.md`.

## Scope (points 2-4)

2. **Flow tests, not only unit tests.** The suite must contain end-to-end user journeys that behave as the real operator would, using the services/routes on a temp data dir (never the real instance, see `dev-workflow.md`). Cover every user-facing area: login/session, clients and config, timesheet entry, invoice creation → numbering → FatturaPA XML → send/PEC → payment, credit notes, reminders, backups, cloud sync, imports/exports, crypto/F24 where present.
3. **Each flow has three kinds of cases**:
   - normal: the happy path, start to end;
   - edge: empty data, limits, boundaries (year change, numbering gap, zero/negative amounts, long text, special characters);
   - unexpected/random user behavior: repeated or double actions, wrong order of steps, abandoned wizards, cancel and retry, invalid or missing input, out-of-sequence calls, concurrent requests, interrupted writes, restart mid-flow. Randomized/fuzzed inputs are welcome when seeded and reproducible.
4. **Every new or changed user-facing feature adds or extends its flow test in the same task.** A user-facing feature without a flow test is not done. If an existing area has no flow coverage, report the gap and propose the test; the goal is certainty that every user function runs without errors.

## Sandbox and complete data model

1. **Tests always run in a sandbox, never on the real instance or real data.** Backend flow tests use a temp data dir (`backend/src/flussi/ambiente.js`: temp `DATA_DIR`, `FOGLIFATTURE_PUNTATORE_DATI` and `FOGLIFATTURE_CLOUD_DIR` pointed to temp, random port). UI simulation tests (`frontend/e2e/`) run the same sandbox server in-process (`creaAmbiente({ statico: true })` serves `frontend/dist`, so run `npm run build` first) on a random port, never 1969; routes not mounted in the sandbox (updates, AI, external network) answer 404, so nothing leaves the machine. Never log in to real cloud accounts or use real credentials.
2. **Complete fictitious data model.** Flows start from a seeded dataset that covers the whole model, not a minimal stub: supplier, several clients (IT, foreign, deactivated, BTC payment, with/without rivalsa INPS), timesheets, invoices in every state (draft, sent, accepted, rejected, paid, partially paid, credit note), numbering sequence, F24 payments, BTC movements/lots, import proposals, backup settings. The seed lives in `backend/src/flussi/datiModello.js` (generated, fully fictitious, example.com addresses). If a model area is missing from the seed, **complete the seed first**, then write the flow. The `.claude/memory-private/dati-demo-cripto/` set remains the crypto reference.
3. **Full CRUD in the flows**: every entity is exercised through insert, read, modify and delete (or deactivate where only logical deletion exists), including the rejected variants (delete of an entity with dependent data, edit of a locked/accepted invoice, duplicate insert), and the state after each step is verified from the API and from disk.

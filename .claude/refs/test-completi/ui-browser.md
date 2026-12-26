# UI simulation (browser)

Moved verbatim from `rules/test-completi.md`.

- The UI suite drives the real built frontend like a user: first-run terms, every view, forms (insert/edit/delete/cancel with button, Esc and click outside), timesheet entry, invoice emission, F24, Bitcoin, and a seeded random clicker (`utenteCasuale.test.js`, reproduce with `SEME=<n>`).
- Every UI test fails on any JS error or unexpected console error (`ui.verificaNessunErrore()`); native `alert/confirm` dialogs are errors (see `ui-design.md`).
- A new or changed view/popup/form adds or extends its UI test in the same task. Run `npm run build` in `frontend/` before the UI suite so it exercises the current code.
- Never log in to real accounts or hit real services from these tests.

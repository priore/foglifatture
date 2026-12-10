import { test, beforeEach } from 'node:test';
import assert from 'node:assert/strict';

// Minimo di browser: il cliente attivo si legge da localStorage al caricamento del modulo.
Object.defineProperty(globalThis, 'localStorage', { value: { getItem: () => null, setItem() {} }, configurable: true });

const { eseguiComando, gestisciTasto, collegaRouter, registraSalva, SEZIONI } = await import('./useScorciatoie.js');
const { ricercaAperta, chiudiRicerca } = await import('./useRicerca.js');
const { aggiornaGestioniClienti } = await import('./useClienteAttivo.js');
const { capacita } = await import('./useCapacita.js');
// Il finto `document` arriva dopo gli import: Vue, al caricamento, ne vorrebbe uno vero.
let popup = null;
globalThis.document = { querySelector: () => popup };

let andate;
let salvati;
collegaRouter({ currentRoute: { value: { path: '/dashboard' } }, push: (p) => andate.push(p) });
registraSalva(() => { salvati += 1; });
beforeEach(() => { andate = []; salvati = 0; popup = null; chiudiRicerca(); capacita.piattaforma = 'desktop'; aggiornaGestioniClienti([]); });

const tasto = (extra) => {
  const e = { code: '', key: '', altKey: false, ctrlKey: false, metaKey: false, shiftKey: false, fermato: false, preventDefault() { this.fermato = true; }, ...extra };
  gestisciTasto(e, false);
  return e;
};
const alt2 = (extra) => tasto({ code: 'Digit2', key: '™', altKey: true, ...extra });
const ctrlS = (extra) => tasto({ code: 'KeyS', key: 's', ctrlKey: true, ...extra });
const campo = { matches: () => true };

test('comandi: sezioni, nuova fattura, cerca, salva, nome sconosciuto', () => {
  for (let i = 2; i <= 6; i++) assert.equal(eseguiComando(`sezione-${i}`), true);
  assert.deepEqual(andate, SEZIONI.slice(1));
  assert.equal(eseguiComando('sezione-1'), true, 'già lì: nessuna navigazione');
  assert.equal(andate.length, 5);
  eseguiComando('nuova-fattura');
  const oggi = new Date();
  assert.deepEqual(andate.at(-1), { path: '/fattura', query: { anno: oggi.getFullYear(), mese: oggi.getMonth() + 1 } });
  for (const n of ['sezione-7', 'sezione-0', 'boh']) assert.equal(eseguiComando(n), false);
  assert.equal(eseguiComando('salva'), true);
  assert.equal(salvati, 1);
  assert.equal(eseguiComando('cerca'), true);
  assert.equal(ricercaAperta.value, true);
});

test('popup o ricerca aperti: nessun comando', () => {
  for (const apri of [() => { popup = {}; }, () => { popup = null; ricercaAperta.value = true; }]) {
    apri();
    for (const n of ['sezione-2', 'salva', 'nuova-fattura']) assert.equal(eseguiComando(n), false);
    assert.equal(alt2().fermato, false);
    assert.equal(ctrlS().fermato, true, 'mai «Salva pagina» del browser');
  }
  assert.deepEqual([andate, salvati], [[], 0]);
});

test('Alt+cifra: non nei campi, non con altri modificatori né durante la composizione', () => {
  for (const extra of [{ target: campo }, { target: { isContentEditable: true } }, { ctrlKey: true }, { metaKey: true }, { shiftKey: true }, { isComposing: true }, { altKey: false }, { code: 'Digit7' }]) alt2(extra);
  assert.deepEqual(andate, []);
  assert.equal(alt2().fermato, true);
  assert.deepEqual(andate, ['/timesheet']);
});

test('Ctrl+S: salva anche in un campo; AltGr, Shift, ripetizione e composizione no', () => {
  assert.equal(ctrlS({ target: campo }).fermato, true);
  assert.equal(salvati, 1);
  for (const extra of [{ altKey: true }, { shiftKey: true }, { metaKey: true }]) assert.equal(ctrlS(extra).fermato, false);
  ctrlS({ repeat: true });
  ctrlS({ isComposing: true });
  assert.equal(salvati, 1);
});

test('fuori dal desktop i tasti sono dell\'host, i comandi restano', () => {
  capacita.piattaforma = 'macos';
  assert.equal(ctrlS().fermato, false);
  assert.equal(alt2().fermato, false);
  assert.deepEqual([andate, salvati], [[], 0]);
  assert.equal(eseguiComando('salva'), true);
});

test('cliente solo fatture: Alt+2 non apre il Timesheet', () => {
  aggiornaGestioniClienti([{ id: 'a', attivo: true, gestione: 'fatture' }]);
  assert.equal(eseguiComando('sezione-2'), false);
  assert.deepEqual(andate, []);
});

test('salva: chi si smonta dopo non toglie il gestore di chi è arrivato', () => {
  let nuovo = 0;
  const togliVecchio = registraSalva(() => {});
  const togliNuovo = registraSalva(() => { nuovo += 1; });
  togliVecchio();
  assert.equal(eseguiComando('salva'), true);
  assert.equal(nuovo, 1);
  togliNuovo();
  assert.equal(eseguiComando('salva'), false);
});

test('salva: la pagina che ora non può salvare fa tornare false', () => {
  const togli = registraSalva(() => false);
  assert.equal(eseguiComando('salva'), false);
  togli();
});

test('Ctrl+S su tastiere non latine vale il tasto fisico; un\'altra lettera latina no', () => {
  const togli = registraSalva(() => { salvati += 1; });
  for (const key of ['ы', 'σ', 'ד']) assert.equal(ctrlS({ key }).fermato, true, key);
  assert.equal(salvati, 3);
  for (const key of ['o', 'ş', 'ö', ';', 'Dead']) assert.equal(ctrlS({ key }).fermato, false, key);
  assert.equal(ctrlS({ key: 'ы', code: 'KeyA' }).fermato, false, 'altro tasto fisico');
  assert.equal(salvati, 3);
  togli();
});

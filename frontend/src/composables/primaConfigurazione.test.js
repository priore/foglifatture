import { test } from 'node:test';
import assert from 'node:assert/strict';
import { primaConfigurazioneDovuta, archivioGiaPieno, erroriCliente, erroriDati, leggiTariffa, erroriCampiMancanti } from './primaConfigurazione.js';

const passi = (fatti) => ['dati', 'cliente', 'pec', 'backup', 'fattura'].map((id) => ({ id, fatto: fatti.includes(id) }));

test('dovuta solo con dati, cliente e fattura tutti da fare e senza flag', () => {
  assert.equal(primaConfigurazioneDovuta({ config: {}, passi: passi([]) }), true);
  assert.equal(primaConfigurazioneDovuta({ config: {}, passi: passi(['pec', 'backup']) }), true);
});

test('non dovuta se uno tra dati, cliente, fattura è fatto o il flag è acceso', () => {
  for (const id of ['dati', 'cliente', 'fattura']) assert.equal(primaConfigurazioneDovuta({ config: {}, passi: passi([id]) }), false);
  assert.equal(primaConfigurazioneDovuta({ config: { primaConfigurazioneChiusa: true }, passi: passi([]) }), false);
});

test('config assente o passi assenti: non si rompe', () => {
  assert.equal(primaConfigurazioneDovuta({}), true);
  assert.equal(archivioGiaPieno(null), false);
});

test('archivio già pieno: fornitore con nome o qualunque cliente con nome; il segnaposto vuoto non conta', () => {
  assert.equal(archivioGiaPieno({ fornitore: { denominazione: 'Studio' }, clienti: [] }), true);
  assert.equal(archivioGiaPieno({ fornitore: {}, clienti: [{ id: 'a', denominazione: 'Cliente', attivo: true }] }), true);
  assert.equal(archivioGiaPieno({ fornitore: {}, clienti: [{ id: 'a', denominazione: 'Cliente', attivo: false }] }), true, 'un cliente disattivato ha comunque dati: non si sovrascrive');
  assert.equal(archivioGiaPieno({ fornitore: { denominazione: '  ' }, clienti: [{ id: 'a', denominazione: '', attivo: true }] }), false);
});

test('tariffa con virgola o punto, testo non numerico', () => {
  assert.equal(leggiTariffa('45,50'), 45.5);
  assert.equal(leggiTariffa(' 45.5 '), 45.5);
  assert.ok(Number.isNaN(leggiTariffa('abc')));
});

test('cliente: nome obbligatorio; tariffa positiva solo per chi registra le ore', () => {
  assert.deepEqual(erroriCliente({ nome: 'Rossi', gestione: 'timesheet', tariffa: '45' }), {});
  assert.deepEqual(Object.keys(erroriCliente({ nome: '', gestione: 'timesheet', tariffa: '45' })), ['nome']);
  for (const t of ['', '0', '-3', 'abc']) assert.deepEqual(Object.keys(erroriCliente({ nome: 'Rossi', gestione: 'timesheet', tariffa: t })), ['tariffa']);
  assert.deepEqual(erroriCliente({ nome: 'Rossi', gestione: 'fatture', tariffa: '' }), {});
});

test('dati: nome e partita IVA di undici cifre', () => {
  assert.deepEqual(erroriDati({ nome: 'Mario', partitaIva: '01234567890' }), {});
  assert.deepEqual(Object.keys(erroriDati({ nome: '', partitaIva: '' })), ['nome', 'partitaIva']);
  assert.match(erroriDati({ nome: 'Mario', partitaIva: '1234567' }).partitaIva, /undici/);
});

test('campi mancanti: vuoti e formati sbagliati segnalati per chiave, validi passano', () => {
  const m = [
    { sezione: 'fornitore', campo: 'codiceFiscale', etichetta: 'Codice fiscale' },
    { sezione: 'fornitore', campo: 'cap', etichetta: 'CAP' },
    { sezione: 'cliente', campo: 'provincia', etichetta: 'Provincia' },
    { sezione: 'cliente', campo: 'indirizzo', etichetta: 'Indirizzo' },
  ];
  const ok = { 'fornitore.codiceFiscale': 'RSSMRA80A01H501U', 'fornitore.cap': '00100', 'cliente.provincia': 'mi', 'cliente.indirizzo': 'Via Roma 1' };
  assert.deepEqual(erroriCampiMancanti(m, ok), {});
  const ko = erroriCampiMancanti(m, { 'fornitore.codiceFiscale': 'xx', 'fornitore.cap': '123', 'cliente.provincia': 'Milano', 'cliente.indirizzo': '  ' });
  assert.deepEqual(Object.keys(ko).sort(), ['cliente.indirizzo', 'cliente.provincia', 'fornitore.cap', 'fornitore.codiceFiscale']);
  assert.match(ko['cliente.indirizzo'], /obbligatorio.*Indirizzo/);
  // Cliente estero: l'identificativo fiscale non ha undici cifre.
  const estero = [{ sezione: 'cliente', campo: 'partitaIva', etichetta: 'Identificativo fiscale' }];
  assert.deepEqual(erroriCampiMancanti(estero, { 'cliente.partitaIva': 'DE123456789' }, { clienteEstero: true }), {});
  assert.ok(erroriCampiMancanti(estero, { 'cliente.partitaIva': 'DE123456789' })['cliente.partitaIva']);
  assert.ok(erroriCampiMancanti(estero, { 'cliente.partitaIva': 'DE 12' }, { clienteEstero: true })['cliente.partitaIva']);
});

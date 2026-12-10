import { test } from 'node:test';
import assert from 'node:assert/strict';
import { calcolaPerIniziare } from './perIniziareService.js';

const completa = {
  fornitore: { denominazione: 'Studio Esempio', partitaIva: '01234567890', regimeFiscale: 'RF19' },
  clienti: [{ id: 'c1', attivo: true, denominazione: 'Cliente Esempio' }],
  pec: { smtpHost: 'smtp.example.com', casellaMittente: 'studio@example.com', passwordMittente: 'x' },
  backup: { abilitato: true, percorsoDestinazione: '/tmp/backup' },
};
const fatti = (r) => r.passi.filter((p) => p.fatto).map((p) => p.id);

test('config nulla o assente: nessun errore', () => {
  assert.equal(calcolaPerIniziare({ config: null }).completati, 0);
  assert.equal(calcolaPerIniziare({}).completati, 0);
});

test('configurazione vuota: nessun passo fatto', () => {
  const r = calcolaPerIniziare({});
  assert.equal(r.totale, 5);
  assert.equal(r.completati, 0);
});

test('tutto compilato e una fattura: checklist completa', () => {
  const r = calcolaPerIniziare({ config: completa, fatture: 1 });
  assert.deepEqual(fatti(r), ['dati', 'cliente', 'pec', 'backup', 'fattura']);
  assert.equal(r.completati, r.totale);
});

test('dati fornitore: servono denominazione, partita IVA e regime', () => {
  const senzaIva = { ...completa, fornitore: { ...completa.fornitore, partitaIva: '  ' } };
  assert.ok(!fatti(calcolaPerIniziare({ config: senzaIva })).includes('dati'));
  const senzaRegime = { ...completa, fornitore: { ...completa.fornitore, regimeFiscale: '' } };
  assert.ok(!fatti(calcolaPerIniziare({ config: senzaRegime })).includes('dati'));
});

test('cliente: un cliente disattivato non conta', () => {
  assert.ok(!fatti(calcolaPerIniziare({ config: { ...completa, clienti: [{ id: 'c1', attivo: false, denominazione: 'Cliente Esempio' }] } })).includes('cliente'));
  assert.ok(fatti(calcolaPerIniziare({ config: { ...completa, clienti: [{ id: 'c1', denominazione: 'Cliente Esempio' }] } })).includes('cliente'));
  // il cliente vuoto che la configurazione crea da sola non è «il primo cliente»
  assert.ok(!fatti(calcolaPerIniziare({ config: { ...completa, clienti: [{ id: 'c1', attivo: true, denominazione: '' }] } })).includes('cliente'));
});

test('PEC: servono host, casella e password', () => {
  for (const campo of ['smtpHost', 'casellaMittente', 'passwordMittente']) {
    const config = { ...completa, pec: { ...completa.pec, [campo]: '' } };
    assert.ok(!fatti(calcolaPerIniziare({ config })).includes('pec'), campo);
  }
});

test('backup: abilitato e con cartella di destinazione', () => {
  assert.ok(!fatti(calcolaPerIniziare({ config: { ...completa, backup: { abilitato: true, percorsoDestinazione: '' } } })).includes('backup'));
  assert.ok(!fatti(calcolaPerIniziare({ config: { ...completa, backup: { abilitato: false, percorsoDestinazione: '/tmp/b' } } })).includes('backup'));
});

test('ogni passo ha un percorso verso cui andare; la prima fattura offre anche l\'import', () => {
  const r = calcolaPerIniziare({});
  for (const p of r.passi) assert.match(p.percorso, /^\//);
  assert.equal(r.passi.find((p) => p.id === 'fattura').alternativa.percorso, '/importa-storico');
});

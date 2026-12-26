import { test } from 'node:test';
import assert from 'node:assert/strict';
import { calcolaDaFare } from './daFareService.js';

const ADESSO = new Date('2026-06-15T10:00:00Z');
const nomiClienti = new Map([['c1', 'Cliente Uno'], ['c2', 'Cliente Due']]);
const base = { adesso: ADESSO, nomiClienti };
const gruppo = (r, tipo) => r.gruppi.find((g) => g.tipo === tipo);

test('dati vuoti: nessuna voce', () => {
  assert.deepEqual(calcolaDaFare({ adesso: ADESSO }), { gruppi: [], totale: 0 });
});

test('mesi con ore senza fattura: solo mesi passati, non quello in corso né quelli già fatturati', () => {
  const r = calcolaDaFare({
    ...base,
    mesiConOre: [
      { anno: 2026, mese: 4, clienteId: 'c1', ore: 160 },
      { anno: 2026, mese: 5, clienteId: 'c1', ore: 150 },
      { anno: 2026, mese: 6, clienteId: 'c1', ore: 40 },
      { anno: 2026, mese: 5, clienteId: 'c2', ore: 0 },
    ],
    fatture: [{ anno: 2026, mese: 4, clienteId: 'c1', numero: '1', invii: [{ stato: 'x' }] }],
  });
  const g = gruppo(r, 'mesi-da-fatturare');
  assert.deepEqual(g.voci.map((v) => `${v.anno}-${v.mese}-${v.clienteId}`), ['2026-5-c1']);
  assert.equal(g.voci[0].percorso, '/fattura?anno=2026&mese=5&cliente=c1');
  assert.equal(g.voci[0].cliente, 'Cliente Uno');
});

test('fatture generate e non inviate: esclude inviate e importate dallo storico', () => {
  const r = calcolaDaFare({
    ...base,
    fatture: [
      { anno: 2026, mese: 3, clienteId: 'c1', numero: '1' },
      { anno: 2026, mese: 4, clienteId: 'c1', numero: '2', invii: [{}] },
      { anno: 2025, mese: 4, clienteId: 'c1', numero: '3', importataDaStorico: true },
    ],
  });
  assert.deepEqual(gruppo(r, 'fatture-da-inviare').voci.map((v) => v.numero), ['1']);
});

test('invii: errore, scarto o nessuna ricevuta oltre 48 ore dell\'ultimo invio; accettati o recenti no', () => {
  const f = (mese, clienteId, invii) => ({ anno: 2026, mese, clienteId, numero: String(mese), invii });
  const r = calcolaDaFare({
    ...base,
    fatture: [
      f(1, 'c1', [{ esito: 'inviata', dataInvio: '2026-06-01T00:00:00Z', esitoSdi: { stato: 'scartata' } }]),
      f(2, 'c1', [{ esito: 'errore-invio', dataInvio: '2026-06-14T00:00:00Z' }]),
      f(3, 'c1', [{ esito: 'inviata', dataInvio: '2026-06-10T00:00:00Z' }]),
      f(4, 'c1', [{ esito: 'inviata', dataInvio: '2026-06-15T08:00:00Z' }]),
      f(5, 'c1', [{ esito: 'inviata', dataInvio: '2026-06-01T00:00:00Z', esitoSdi: { stato: 'accettata' } }]),
      f(6, 'c1', [{ esito: 'inviata', dataInvio: '2026-05-01T00:00:00Z', esitoSdi: { stato: 'scartata' } }, { esito: 'inviata', dataInvio: '2026-05-02T00:00:00Z', esitoSdi: { stato: 'accettata' } }]),
    ],
  });
  assert.deepEqual(gruppo(r, 'fatture-da-risolvere').voci.map((v) => v.stato), ['scartata', 'errore-invio', 'senza ricevuta']);
});

test('fatture scadute: aperte o parziali con scadenza passata; pagate o senza scadenza no', () => {
  const r = calcolaDaFare({
    ...base,
    fatture: [
      { anno: 2026, mese: 1, clienteId: 'c1', numero: '1', nettoAPagare: 100, dataScadenzaPagamento: '2026-06-01', invii: [{}] },
      { anno: 2026, mese: 2, clienteId: 'c1', numero: '2', nettoAPagare: 100, dataScadenzaPagamento: '2026-06-01', pagamenti: [{ data: '2026-06-02', importo: 40 }], invii: [{}] },
      { anno: 2026, mese: 3, clienteId: 'c1', numero: '3', nettoAPagare: 100, dataScadenzaPagamento: '2026-06-01', pagamenti: [{ data: '2026-06-02', importo: 100 }], invii: [{}] },
      { anno: 2026, mese: 4, clienteId: 'c1', numero: '4', nettoAPagare: 100, invii: [{}] },
      { anno: 2026, mese: 5, clienteId: 'c1', numero: '5', nettoAPagare: 100, dataScadenzaPagamento: '2026-06-15', invii: [{}] },
    ],
  });
  const g = gruppo(r, 'fatture-scadute');
  assert.deepEqual(g.voci.map((v) => [v.numero, v.residuo]), [['1', 100], ['2', 60]]);
});

test('F24: da pagare o programmati entro 15 giorni, scaduti inclusi; pagati e lontani no', () => {
  const r = calcolaDaFare({
    ...base,
    f24: [
      { id: 'a', tipo: 'Saldo', stato: 'da_pagare', dataPagamento: '2026-06-30' },
      { id: 'b', tipo: 'Acconto', stato: 'programmato', dataPagamento: '2026-06-10' },
      { id: 'c', tipo: 'INPS', stato: 'da_pagare', dataPagamento: '2026-07-01' },
      { id: 'd', tipo: 'INPS', stato: 'pagato', dataPagamento: '2026-06-20' },
      { id: 'e', tipo: 'INPS', stato: 'annullato', dataPagamento: '2026-06-20' },
    ],
  });
  const g = gruppo(r, 'f24-in-scadenza');
  assert.deepEqual(g.voci.map((v) => [v.id, v.scaduto]), [['a', false], ['b', true]]);
});

test('backup: voce solo se l\'ultimo è fallito; totale somma tutte le voci', () => {
  assert.equal(gruppo(calcolaDaFare({ ...base, backup: { fallito: false } }), 'backup-fallito'), undefined);
  const r = calcolaDaFare({ ...base, backup: { fallito: true, errore: 'disco pieno' }, f24: [{ id: 'a', tipo: 'S', stato: 'da_pagare', dataPagamento: '2026-06-20' }] });
  assert.equal(gruppo(r, 'backup-fallito').voci[0].errore, 'disco pieno');
  assert.equal(r.totale, 2);
});

test('cliente sconosciuto e caratteri speciali nell\'id: percorso codificato', () => {
  const r = calcolaDaFare({ adesso: ADESSO, fatture: [{ anno: 2026, mese: 1, clienteId: 'x y', numero: '1' }] });
  assert.equal(gruppo(r, 'fatture-da-inviare').voci[0].cliente, 'Cliente');
  assert.match(gruppo(r, 'fatture-da-inviare').voci[0].percorso, /cliente=x%20y$/);
});

test('mai inviata o scartata: non è tra le scadute (è già tra le altre voci), niente doppio conteggio', () => {
  const r = calcolaDaFare({
    ...base,
    fatture: [
      { anno: 2026, mese: 1, clienteId: 'c1', numero: '1', nettoAPagare: 100, dataScadenzaPagamento: '2026-06-01' },
      { anno: 2026, mese: 2, clienteId: 'c1', numero: '2', nettoAPagare: 100, dataScadenzaPagamento: '2026-06-01', invii: [{ dataInvio: '2026-05-01T10:00:00Z', esitoSdi: { stato: 'scartata' } }] },
      { anno: 2026, mese: 3, clienteId: 'c1', numero: '3', nettoAPagare: 100, dataScadenzaPagamento: '2026-06-01', invii: [{ dataInvio: '2026-05-01T10:00:00Z', esitoSdi: { stato: 'consegnata' } }] },
      { anno: 2026, mese: 4, clienteId: 'c1', numero: '4', nettoAPagare: 100, dataScadenzaPagamento: '2026-06-01', invii: [{ dataInvio: '2026-05-01T10:00:00Z', esito: 'errore-invio' }] },
    ],
  });
  assert.deepEqual(gruppo(r, 'fatture-scadute').voci.map((v) => v.numero), ['3']);
  assert.equal(r.totale, 4);
});

test('data di invio mancante o illeggibile: la fattura è segnalata come senza ricevuta', () => {
  const r = calcolaDaFare({ ...base, fatture: [{ anno: 2026, mese: 1, clienteId: 'c1', numero: '1', nettoAPagare: 100, invii: [{}] }, { anno: 2026, mese: 2, clienteId: 'c1', numero: '2', nettoAPagare: 100, invii: [{ dataInvio: 'boh' }] }] });
  assert.deepEqual(gruppo(r, 'fatture-da-risolvere').voci.map((v) => v.stato), ['senza ricevuta', 'senza ricevuta']);
});

test('consegnata una volta e rinvio fallito: resta tra le scadute (era già stata emessa)', () => {
  const r = calcolaDaFare({ ...base, fatture: [{ anno: 2026, mese: 1, clienteId: 'c1', numero: '1', nettoAPagare: 100, dataScadenzaPagamento: '2026-06-01', invii: [{ dataInvio: '2026-02-01T10:00:00Z', esitoSdi: { stato: 'consegnata' } }, { dataInvio: '2026-03-01T10:00:00Z', esito: 'errore-invio' }] }] });
  assert.deepEqual(gruppo(r, 'fatture-scadute').voci.map((v) => v.numero), ['1']);
});

test('invio in corso e rinvio fallito: sia tra le scadute sia tra quelle da risolvere; dopo uno scarto no', () => {
  const f = (numero, mese, primo) => ({ anno: 2026, mese, clienteId: 'c1', numero, nettoAPagare: 100, dataScadenzaPagamento: '2026-06-01', invii: [primo, { esito: 'errore-invio', dataInvio: '2026-03-01T10:00:00Z' }] });
  const r = calcolaDaFare({ ...base, fatture: [
    f('1', 1, { esito: 'inviata', dataInvio: '2026-02-01T10:00:00Z' }),
    f('2', 2, { esito: 'inviata', dataInvio: '2026-02-01T10:00:00Z', esitoSdi: { stato: 'scartata' } }),
  ] });
  assert.deepEqual(gruppo(r, 'fatture-scadute').voci.map((v) => v.numero), ['1']);
  assert.deepEqual(gruppo(r, 'fatture-da-risolvere').voci.map((v) => `${v.numero} ${v.stato}`), ['1 errore-invio', '2 errore-invio']);
});

test('cliente disattivato: la fattura scaduta resta da incassare, quella mai inviata no', () => {
  const base = { anno: 2025, clienteId: 'spento', nettoAPagare: 100, dataScadenzaPagamento: '2025-02-28' };
  const inviata = { ...base, mese: 1, numero: '1', invii: [{ esito: 'inviata', dataInvio: '2025-02-01', esitoSdi: { stato: 'consegnata' } }] };
  const mai = { ...base, mese: 2, numero: '2' };
  const { gruppi } = calcolaDaFare({ adesso: new Date('2025-06-01T10:00:00Z'), fatture: [inviata, mai], disattivati: new Set(['spento']) });
  assert.deepEqual(gruppi.map((g) => [g.tipo, g.voci.map((x) => x.numero)]), [['fatture-scadute', ['1']]]);
});

test('mancata consegna salvata come scartata da una versione precedente: fattura emessa, non da risolvere e tra le scadute', () => {
  const r = calcolaDaFare({
    ...base,
    fatture: [{ anno: 2026, mese: 2, clienteId: 'c1', numero: '2', nettoAPagare: 100, dataScadenzaPagamento: '2026-06-01', invii: [{ esito: 'inviata', dataInvio: '2026-05-01T10:00:00Z', esitoSdi: { stato: 'scartata', tipo: 'MC' } }] }],
  });
  assert.equal(gruppo(r, 'fatture-da-risolvere'), undefined);
  assert.equal(gruppo(r, 'fatture-scadute')?.voci.length, 1);
});

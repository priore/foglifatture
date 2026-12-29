import { test, mock } from 'node:test';
import assert from 'node:assert/strict';
import { arricchisciStatoPagamento } from './invoiceService.js';

const fatture = new Map();

function chiave(anno, mese, clienteId) {
  return `${anno}-${mese}-${clienteId}`;
}

mock.module('./invoiceService.js', {
  exports: {
    arricchisciStatoPagamento,
    listMesiFatturati: async () => Array.from(fatture.keys()).map((k) => {
      const [anno, mese, clienteId] = k.split('-');
      return { anno: Number(anno), mese: Number(mese), clienteId };
    }),
    getInvoice: async (anno, mese, clienteId) => fatture.get(chiave(anno, mese, clienteId)) ?? null,
    saveInvoice: async (anno, mese, clienteId, invoice) => {
      fatture.set(chiave(anno, mese, clienteId), invoice);
      return invoice;
    },
  },
});

const { fattureAperte, proponiAbbinamenti, confermaPagamento, confermaPagamentoBtc, confermaPagamentoValuta, eliminaPagamento, impostaMetodoPagamento } = await import('./pagamentiFattureService.js');

function reset(fixture) {
  fatture.clear();
  for (const invoice of fixture) fatture.set(chiave(invoice.anno, invoice.mese, invoice.clienteId), invoice);
}

test('somma pagamenti con residuo floating-point vicino a zero risulta pagata', async () => {
  reset([
    { anno: 2026, mese: 1, clienteId: 'c1', numero: '1', nettoAPagare: 0.3, pagamenti: [{ data: '2026-01-01', importo: 0.1 }, { data: '2026-01-02', importo: 0.2 }] },
  ]);
  const arricchita = arricchisciStatoPagamento(fatture.get('2026-1-c1'));
  assert.equal(arricchita.residuo, 0);
  assert.equal(arricchita.stato, 'pagata');
  const aperte = await fattureAperte();
  assert.equal(aperte.length, 0);
});

test('proponiAbbinamenti ordina i candidati ambigui per vicinanza al residuo', async () => {
  reset([
    { anno: 2026, mese: 1, clienteId: 'a', numero: '1', nettoAPagare: 101, pagamenti: [] },
    { anno: 2026, mese: 2, clienteId: 'b', numero: '2', nettoAPagare: 105, pagamenti: [] },
    { anno: 2026, mese: 3, clienteId: 'c', numero: '3', nettoAPagare: 200, pagamenti: [] },
  ]);
  const [proposta] = await proponiAbbinamenti([{ data: '2026-01-15', importo: 100.5, descrizione: 'bonifico' }]);
  assert.equal(proposta.ambiguo, true);
  assert.deepEqual(proposta.candidati.map((c) => c.numero), ['1', '2', '3']);
});

const aperta = (numero, nettoAPagare) => ({ anno: 2026, mese: Number(numero), clienteId: `c${numero}`, numero, nettoAPagare, pagamenti: [] });
const mov = (data, importo) => ({ data, importo, descrizione: 'bonifico' });

test('proponiAbbinamenti: importo diverso dal residuo non preseleziona, anche con una sola fattura capiente', async () => {
  reset([aperta('1', 600)]);
  const [proposta] = await proponiAbbinamenti([mov('2026-02-01', 200)]);
  assert.equal(proposta.fattura, null);
  assert.equal(proposta.ambiguo, true);
  assert.deepEqual(proposta.candidati.map((c) => c.numero), ['1']);
});

test('proponiAbbinamenti: importo uguale a un solo residuo preseleziona, lasciando le alternative', async () => {
  reset([aperta('1', 600), aperta('2', 900)]);
  const [proposta] = await proponiAbbinamenti([mov('2026-02-01', 600)]);
  assert.equal(proposta.fattura.numero, '1');
  assert.equal(proposta.ambiguo, false);
  assert.deepEqual(proposta.candidati.map((c) => c.numero), ['1', '2']);
});

test('proponiAbbinamenti: due residui uguali restano da scegliere, anche con due movimenti', async () => {
  reset([aperta('1', 600), aperta('2', 600)]);
  const proposte = await proponiAbbinamenti([mov('2026-02-01', 600), mov('2026-03-01', 600)]);
  for (const p of proposte) {
    assert.equal(p.fattura, null);
    assert.equal(p.candidati.length, 2);
  }
});

test('proponiAbbinamenti: la fattura coperta va al movimento più vecchio; agli altri resta selezionabile, in fondo', async () => {
  reset([aperta('1', 600), aperta('2', 900)]);
  const [recente, vecchio, parziale] = await proponiAbbinamenti([mov('2026-03-01', 600), mov('2026-02-01', 600), mov('2026-02-15', 590)]);
  assert.equal(vecchio.fattura.numero, '1');
  assert.deepEqual(vecchio.candidati.map((c) => c.numero), ['1', '2']);
  for (const p of [recente, parziale]) {
    assert.equal(p.fattura, null);
    assert.equal(p.ambiguo, true);
    assert.deepEqual(p.candidati.map((c) => c.numero), ['2', '1']);
  }
});

test('parseImporto: formato italiano, punto decimale, migliaia e simboli', async () => {
  const { parseImporto } = await import('./pagamentiFattureService.js');
  for (const [testo, atteso] of [
    ['1234.56', 1234.56], ['1234,56', 1234.56], ['1.234,56', 1234.56], ['1,234.56', 1234.56], ['1.234', 1234],
    ['1.234.567', 1234567], ['1,234,567.8', 1234567.8], ['0.375', 0.375], ['12.5', 12.5], ['150', 150],
    ['+€ 1.500,00', 1500], ['-50.00', -50],
  ]) assert.equal(parseImporto(testo), atteso, testo);
});

test('estraiMovimentiDaCsv: separatore dentro le virgolette, virgolette nel testo, file con virgola', async () => {
  const { estraiMovimentiDaCsv, intestazioniCsv } = await import('./pagamentiFattureService.js');
  const mapping = { colonnaData: 0, colonnaImporto: 1, colonnaDescrizione: 2 };
  const csv = 'Data,Importo,Causale\n2026-02-01,"1.234,56","pagata fatt. 1, grazie"\n2026-02-02,10.50,tubo 12" nero\n2026-02-03,7.00,altro\n';
  assert.deepEqual(intestazioniCsv(csv), ['Data', 'Importo', 'Causale']);
  assert.deepEqual(estraiMovimentiDaCsv(csv, mapping).map((m) => [m.importo, m.descrizione]), [[1234.56, 'pagata fatt. 1, grazie'], [10.5, 'tubo 12" nero'], [7, 'altro']]);
  assert.deepEqual(estraiMovimentiDaCsv('Data;Importo;Causale\n01/02/2026;100,00;"a;b"', mapping), [{ data: '2026-02-01', importo: 100, descrizione: 'a;b' }]);
});

test('confermaPagamento fa append senza sovrascrivere pagamenti precedenti', async () => {
  reset([
    { anno: 2026, mese: 1, clienteId: 'x', numero: '1', nettoAPagare: 600, pagamenti: [{ data: '2026-01-01', importo: 400 }] },
  ]);
  const aggiornata = await confermaPagamento(2026, 1, 'x', '2026-03-01', 200);
  assert.equal(aggiornata.pagamenti.length, 2);
  assert.equal(aggiornata.residuo, 0);
  assert.equal(aggiornata.stato, 'pagata');
});

test('confermaPagamento con importo in eccesso produce residuo negativo (credito)', async () => {
  reset([
    { anno: 2026, mese: 1, clienteId: 'y', numero: '1', nettoAPagare: 100, pagamenti: [] },
  ]);
  const aggiornata = await confermaPagamento(2026, 1, 'y', '2026-01-10', 120);
  assert.equal(aggiornata.residuo, -20);
  assert.equal(aggiornata.stato, 'pagata');
});

test('eliminaPagamento ricalcola il residuo', async () => {
  reset([
    { anno: 2026, mese: 1, clienteId: 'z', numero: '1', nettoAPagare: 600, pagamenti: [{ data: '2026-01-01', importo: 400 }, { data: '2026-03-01', importo: 200 }] },
  ]);
  const aggiornata = await eliminaPagamento(2026, 1, 'z', 1);
  assert.equal(aggiornata.pagamenti.length, 1);
  assert.equal(aggiornata.residuo, 200);
});

const TXID_VALIDO = 'a'.repeat(64);

test('confermaPagamentoBtc calcola importo EUR da satoshi e cambio, arrotondato', async () => {
  reset([
    { anno: 2026, mese: 1, clienteId: 'btc1', numero: '1', nettoAPagare: 500, pagamenti: [] },
  ]);
  const aggiornata = await confermaPagamentoBtc(2026, 1, 'btc1', '2026-01-05', {
    txid: TXID_VALIDO, satoshi: 500000, cambioEurBtc: 100000, fonteCambio: 'Kraken', dataOraCambio: '2026-01-05T10:00:00Z', indirizzoDestinatario: 'bc1qxyz',
  });
  assert.equal(aggiornata.pagamenti.length, 1);
  assert.equal(aggiornata.pagamenti[0].importo, 500);
  assert.equal(aggiornata.pagamenti[0].btc.txid, TXID_VALIDO);
  assert.equal(aggiornata.stato, 'pagata');
});

test('confermaPagamentoBtc rifiuta TXID non valido', async () => {
  reset([{ anno: 2026, mese: 1, clienteId: 'btc2', numero: '1', nettoAPagare: 100, pagamenti: [] }]);
  await assert.rejects(
    () => confermaPagamentoBtc(2026, 1, 'btc2', '2026-01-05', { txid: 'non-esadecimale', satoshi: 100000, cambioEurBtc: 100000, indirizzoDestinatario: 'bc1qxyz' }),
    /TXID non valido/,
  );
});

test('confermaPagamentoBtc rifiuta satoshi a 0', async () => {
  reset([{ anno: 2026, mese: 1, clienteId: 'btc3', numero: '1', nettoAPagare: 100, pagamenti: [] }]);
  await assert.rejects(
    () => confermaPagamentoBtc(2026, 1, 'btc3', '2026-01-05', { txid: TXID_VALIDO, satoshi: 0, cambioEurBtc: 100000, indirizzoDestinatario: 'bc1qxyz' }),
    /Satoshi non valido/,
  );
});

test('confermaPagamentoBtc: rata BTC dopo rata bonifico chiude il residuo', async () => {
  reset([
    { anno: 2026, mese: 1, clienteId: 'btc4', numero: '1', nettoAPagare: 600, pagamenti: [{ data: '2026-01-01', importo: 400 }] },
  ]);
  const aggiornata = await confermaPagamentoBtc(2026, 1, 'btc4', '2026-01-10', {
    txid: TXID_VALIDO, satoshi: 200000, cambioEurBtc: 100000, indirizzoDestinatario: 'bc1qxyz',
  });
  assert.equal(aggiornata.pagamenti.length, 2);
  assert.equal(aggiornata.residuo, 0);
  assert.equal(aggiornata.stato, 'pagata');
});

test('retro-compatibilità: fattura col vecchio formato (solo dataPagamento) riceve rata BTC senza perdere lo storico', async () => {
  reset([
    { anno: 2026, mese: 1, clienteId: 'btc5', numero: '1', nettoAPagare: 300, dataPagamento: '2026-01-01' },
  ]);
  // vecchio formato: nettoAPagare interamente "pagato" dalla migrazione in lettura (dataPagamento → pagamenti[0])
  const aggiornata = await confermaPagamentoBtc(2026, 1, 'btc5', '2026-01-10', {
    txid: TXID_VALIDO, satoshi: 100000, cambioEurBtc: 50000, indirizzoDestinatario: 'bc1qxyz',
  });
  assert.equal(aggiornata.pagamenti.length, 2);
  assert.equal(aggiornata.pagamenti[0].data, '2026-01-01');
  assert.equal(aggiornata.pagamenti[1].btc.txid, TXID_VALIDO);
});

test('eliminaPagamento conserva il campo btc delle rate rimanenti', async () => {
  reset([
    { anno: 2026, mese: 1, clienteId: 'btc6', numero: '1', nettoAPagare: 300, pagamenti: [{ data: '2026-01-01', importo: 100 }] },
  ]);
  await confermaPagamentoBtc(2026, 1, 'btc6', '2026-01-05', {
    txid: TXID_VALIDO, satoshi: 200000, cambioEurBtc: 100000, indirizzoDestinatario: 'bc1qxyz',
  });
  const aggiornata = await eliminaPagamento(2026, 1, 'btc6', 0);
  assert.equal(aggiornata.pagamenti.length, 1);
  assert.equal(aggiornata.pagamenti[0].btc.txid, TXID_VALIDO);
});

test('eliminaPagamento su indice fuori range lancia errore', async () => {
  reset([
    { anno: 2026, mese: 1, clienteId: 'w', numero: '1', nettoAPagare: 100, pagamenti: [{ data: '2026-01-01', importo: 100 }] },
  ]);
  await assert.rejects(() => eliminaPagamento(2026, 1, 'w', 5), /non trovato/);
});

test('rilevaMappingColonne: la mappatura salvata con la vecchia firma vale se gli indici esistono nelle colonne', async () => {
  const { rilevaMappingColonne } = await import('./pagamentiFattureService.js');
  const { createHash } = await import('node:crypto');
  const { setDataDir, writeJson } = await import('../lib/jsonStore.js');
  const { mkdtemp, rm } = await import('node:fs/promises');
  const { tmpdir } = await import('node:os');
  const { join } = await import('node:path');
  const cartella = await mkdtemp(join(tmpdir(), 'mappatura-'));
  setDataDir(cartella);
  const mapping = { colonnaData: 0, colonnaImporto: null, colonnaEntrate: 1, colonnaDescrizione: 2 }; // campo inutilizzato a null
  await writeJson('pagamentiMappingColonne.json', { [createHash('sha256').update('data;importo;causale').digest('hex')]: mapping });
  assert.deepEqual(await rilevaMappingColonne(['Data', 'Importo', 'Causale'], 'Data;Importo;Causale'), mapping);
  await rm(cartella, { recursive: true, force: true });
});

test('estraiMovimentiDaCsv: salta solo le righe di saldo del conto, non gli incassi con causale "Saldo …"', async () => {
  const { estraiMovimentiDaCsv } = await import('./pagamentiFattureService.js');
  const saldi = ['Saldo', 'SALDO INIZIALE', 'Saldo finale al 31/01/2026', 'Saldo contabile', 'Saldo disponibile:', 'Saldo al 31.12.2025', 'Saldo del conto al 01-02-2026', 'Saldo c/c'];
  const incassi = ['Saldo fattura n. 12', 'SALDO FT 3/2026', 'Saldo parcella di gennaio', 'Saldo 12/2026 fattura', 'Saldo al netto ritenute', 'Saldo finale lavori'];
  const csv = ['Data;Importo;Causale', ...[...saldi, ...incassi].map((c) => `01/02/2026;10,00;${c}`)].join('\n');
  assert.deepEqual(estraiMovimentiDaCsv(csv, { colonnaData: 0, colonnaImporto: 1, colonnaDescrizione: 2 }).map((m) => m.descrizione), incassi);
});

test('estraiMovimentiDaCsv: una virgoletta spaiata non fa sparire l\'incasso della riga successiva', async () => {
  const { estraiMovimentiDaCsv } = await import('./pagamentiFattureService.js');
  const csv = 'Data;Importo;Causale\n01/02/2026;10,00;"Bonifico Rossi\n02/02/2026;1.500,00;Saldo fattura 7 - monitor 27"\n03/02/2026;30,00;altro';
  assert.deepEqual(estraiMovimentiDaCsv(csv, { colonnaData: 0, colonnaImporto: 1, colonnaDescrizione: 2 }).map((m) => m.importo), [10, 1500, 30]);
});

const conModalita = (modalita, extra = {}) => ({ anno: 2026, mese: 1, clienteId: 'm', nettoAPagare: 1000, pagamenti: [], ...(modalita && { pagamento: { modalita } }), ...extra });

test('metodo proposto dalla fattura: codice dell\'elenco, mai BTC né codici sconosciuti, anche in valuta', async () => {
  for (const [modalita, atteso] of [['MP05', 'MP05'], ['MP02', 'MP02'], ['BTC', undefined], ['MP99', undefined], ['toString', undefined], [null, undefined]]) {
    reset([conModalita(modalita)]);
    const rata = (await confermaPagamento(2026, 1, 'm', '2026-02-01', 10)).pagamenti[0];
    assert.equal(rata.metodo, atteso, String(modalita));
    assert.equal('metodo' in rata, atteso !== undefined);
  }
  reset([conModalita('MP19')]);
  const valuta = await confermaPagamentoValuta(2026, 1, 'm', '2026-02-01', { codiceValuta: 'USD', importoValuta: 11, cambio: 1.1 });
  assert.equal(valuta.pagamenti[0].metodo, 'MP19');
});

test('impostaMetodoPagamento: cambia, toglie e rifiuta senza scrivere', async () => {
  const pagamenti = [{ data: '2026-02-01', importo: 10, metodo: 'MP05' }, { data: '2026-02-02', importo: 20, btc: { txid: 'x' } }];
  reset([conModalita('MP05', { pagamenti })]);
  const imposta = (indice, metodo, cliente = 'm') => impostaMetodoPagamento(2026, 1, cliente, indice, metodo);
  await assert.rejects(imposta(0, 'MP99'), /Metodo di incasso non valido/);
  for (const metodo of [['MP01'], 0, false, NaN]) await assert.rejects(imposta(0, metodo), /Metodo di incasso non valido/);
  await assert.rejects(imposta(0, 'MP01', 'assente'), /Fattura non trovata/);
  await assert.rejects(imposta(5, 'MP01'), /Pagamento non trovato/);
  await assert.rejects(imposta(1, 'MP01'), /Incasso in BTC/);
  await assert.rejects(imposta(0, 'BTC'), /Registra incasso in BTC/);
  assert.equal(fatture.get('2026-1-m').pagamenti, pagamenti);
  assert.equal((await imposta(0, 'MP01')).pagamenti[0].metodo, 'MP01');
  for (const vuoto of ['', null, undefined]) {
    await imposta(0, 'MP02');
    assert.equal('metodo' in (await imposta(0, vuoto)).pagamenti[0], false);
  }
  assert.deepEqual(fatture.get('2026-1-m').pagamenti[1], pagamenti[1]);
});

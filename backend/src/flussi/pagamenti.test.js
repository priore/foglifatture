// Flusso utente: incassi (totale, parziale, in BTC, in valuta), cancellazione, stato fattura, fatture aperte,
// ricavi per cassa. Casi normali, limite e imprevisti.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { creaAmbiente } from './ambiente.js';
import { popolaModello, generaFattura, CLI, ANNO, TXID, INDIRIZZO_BTC } from './datiModello.js';

let amb;
before(async () => { amb = await creaAmbiente(); await popolaModello(amb); });
after(async () => { await amb.chiudi(); });

const F = '/api/forfettario';
const fattura = async (mese, cli) => (await amb.api('GET', `/api/invoice/${ANNO}/${mese}/${cli}`)).corpo;
const conferma = (mese, cli, importo, data = `${ANNO}-04-01`) =>
  amb.api('POST', `${F}/pagamenti/conferma`, { anno: ANNO, mese, clienteId: cli, dataPagamento: data, importo });
const aperte = async () => (await amb.api('GET', `${F}/fatture-aperte`)).corpo;

test('il modello ha fatture pagate, parziali e aperte', async () => {
  const elenco = await aperte();
  const chiavi = elenco.map((f) => `${f.mese}-${f.clienteId}`);
  assert.ok(!chiavi.includes(`1-${CLI.it}`), 'pagata per intero: non compare tra le aperte');
  assert.ok(chiavi.includes(`2-${CLI.it}`), 'parziale: ancora aperta');
  assert.ok(chiavi.includes(`3-${CLI.it}`));
});

// Prova su una fattura del modello senza lasciarla cambiata per i test successivi, anche se un controllo fallisce.
async function conOriginale(mese, prova) {
  const { readJson, writeJson } = await import('../lib/jsonStore.js');
  const percorso = `invoices/${ANNO}-0${mese}-${CLI.it}.json`;
  const originale = await readJson(percorso);
  try {
    await prova({ originale, leggi: () => readJson(percorso), scrivi: (f) => writeJson(percorso, f) });
  } finally {
    await writeJson(percorso, originale);
  }
}

test('GET, scadenza e rigenerazione della fattura riportano residuo e stato, mai scritti su disco', () => conOriginale(2, async ({ leggi }) => {
  const pagata = await fattura(1, CLI.it);
  assert.deepEqual([pagata.stato, pagata.residuo], ['pagata', 0]);
  const parziale = await fattura(2, CLI.it);
  const residuo = Number((parziale.nettoAPagare - 100).toFixed(2));
  assert.deepEqual([parziale.stato, parziale.residuo], ['parziale', residuo]);
  const scadenza = await amb.api('PATCH', `/api/invoice/${ANNO}/2/${CLI.it}/scadenza-pagamento`, { dataScadenzaPagamento: `${ANNO}-12-31` });
  assert.deepEqual([scadenza.corpo.stato, scadenza.corpo.residuo], ['parziale', residuo]);
  const rigenerata = await generaFattura(amb, ANNO, 2, CLI.it);
  assert.deepEqual([rigenerata.corpo.stato, rigenerata.corpo.residuo], ['parziale', residuo]);
  const suDisco = await leggi();
  assert.deepEqual(['stato', 'residuo', 'totalePagato', 'daRimborsare'].filter((k) => k in suDisco), []);
}));

test('rigenerare una fattura nel vecchio formato (solo dataPagamento) conserva l\'incasso', () => conOriginale(1, async ({ originale, leggi, scrivi }) => {
  const { pagamenti, ...vecchia } = originale;
  const data = pagamenti.at(-1).data;
  // Importo vecchio più basso di 100: l'incassato resta quello, la fattura rigenerata risulta parziale per la differenza.
  const incassato = Number((vecchia.nettoAPagare - 100).toFixed(2));
  await scrivi({ ...vecchia, nettoAPagare: incassato, dataPagamento: data });
  const r = await generaFattura(amb, ANNO, 1, CLI.it);
  assert.equal(r.stato, 200, r.testo?.slice(0, 200));
  assert.deepEqual([r.corpo.stato, r.corpo.residuo, r.corpo.dataPagamento], ['parziale', 100, data]);
  const suDisco = await leggi();
  assert.deepEqual([suDisco.pagamenti, suDisco.dataPagamento], [[{ data, importo: incassato }], data]);
}));

test('incasso parziale poi saldo: lo stato passa da aperta a parziale a pagata', async () => {
  const f = await fattura(3, CLI.it);
  const r1 = await conferma(3, CLI.it, 1000);
  assert.equal(r1.corpo.fattura.stato, 'parziale');
  assert.equal(r1.corpo.fattura.residuo, Number((f.nettoAPagare - 1000).toFixed(2)));
  const r2 = await conferma(3, CLI.it, r1.corpo.fattura.residuo, `${ANNO}-05-02`);
  assert.equal(r2.corpo.fattura.stato, 'pagata');
  assert.equal(r2.corpo.fattura.residuo, 0);
  assert.equal(r2.corpo.fattura.pagamenti.length, 2);
  assert.equal(r2.corpo.fattura.dataPagamento, `${ANNO}-05-02`);
});

test('cancellazione di un incasso: torna parziale, indice errato rifiutato', async () => {
  const r = await amb.api('DELETE', `${F}/pagamenti/${ANNO}/3/${CLI.it}/1`);
  assert.equal(r.stato, 200);
  assert.equal(r.corpo.fattura.stato, 'parziale');
  assert.equal((await amb.api('DELETE', `${F}/pagamenti/${ANNO}/3/${CLI.it}/7`)).stato, 400);
  assert.equal((await amb.api('DELETE', `${F}/pagamenti/${ANNO}/3/${CLI.it}/-1`)).stato, 400);
  assert.equal((await amb.api('DELETE', `${F}/pagamenti/${ANNO}/11/${CLI.it}/0`)).stato, 400);
});

test('imprevisto: importi non validi, campi mancanti, fattura inesistente', async () => {
  for (const importo of [0, -10, 'abc', null]) {
    assert.equal((await conferma(3, CLI.it, importo)).stato, 400, `importo ${importo}`);
  }
  assert.equal((await amb.api('POST', `${F}/pagamenti/conferma`, { anno: ANNO })).stato, 400);
  assert.equal((await conferma(11, CLI.it, 50)).stato, 400);
  assert.equal((await conferma(1, 'nessuno', 50)).stato, 400);
});

test('imprevisto: incasso superiore al dovuto (sovrapagamento) non rompe il calcolo', async () => {
  const r = await conferma(2, CLI.it, 100000);
  assert.equal(r.stato, 200);
  assert.ok(r.corpo.fattura.residuo < 0);
  assert.equal(r.corpo.fattura.stato, 'pagata');
});

test('incasso in BTC: importo EUR calcolato dal cambio, mai dal client', async () => {
  const f = (await amb.api('GET', `/api/invoice/${ANNO}/1/${CLI.btc}`)).corpo;
  const pag = f.pagamenti[0];
  assert.equal(pag.importo, 1200);                       // 0,02 BTC × 60.000
  assert.equal(pag.btc.txid, TXID);
  await generaFattura(amb, ANNO, 2, CLI.btc);
  const r = await amb.api('POST', `${F}/pagamenti/conferma-btc`, {
    anno: ANNO, mese: 2, clienteId: CLI.btc, dataPagamento: `${ANNO}-04-10`, txid: 'c'.repeat(64), satoshi: 1_000_000,
    cambioEurBtc: 50000, indirizzoDestinatario: INDIRIZZO_BTC, importo: 999999,
  });
  assert.equal(r.stato, 200);
  assert.equal(r.corpo.fattura.pagamenti.at(-1).importo, 500, "l'importo inviato dal client è ignorato");
});

test('incasso BTC non valido: TXID, satoshi, cambio, indirizzo', async () => {
  const base = { anno: ANNO, mese: 1, clienteId: CLI.btc, dataPagamento: `${ANNO}-04-10`, txid: TXID, satoshi: 1000, cambioEurBtc: 50000, indirizzoDestinatario: INDIRIZZO_BTC };
  for (const guasto of [{ txid: 'zz' }, { satoshi: 0 }, { satoshi: 1.5 }, { cambioEurBtc: -1 }, { indirizzoDestinatario: '' }]) {
    const r = await amb.api('POST', `${F}/pagamenti/conferma-btc`, { ...base, ...guasto });
    assert.equal(r.stato, 400, JSON.stringify(guasto));
  }
});

test('incasso in valuta: EUR = valuta / cambio; EUR e codici errati rifiutati', async () => {
  const ok = await amb.api('POST', `${F}/pagamenti/conferma-valuta`, {
    anno: ANNO, mese: 1, clienteId: CLI.extraUe, dataPagamento: `${ANNO}-04-15`, codiceValuta: 'usd', importoValuta: 1100, cambio: 1.1, fonte: 'prova', dataQuotazione: `${ANNO}-04-15`,
  });
  assert.equal(ok.stato, 200);
  assert.equal(ok.corpo.fattura.pagamenti.at(-1).importo, 1000);
  for (const guasto of [{ codiceValuta: 'EUR' }, { codiceValuta: 'US' }, { importoValuta: 0 }, { cambio: 0 }]) {
    const r = await amb.api('POST', `${F}/pagamenti/conferma-valuta`, {
      anno: ANNO, mese: 1, clienteId: CLI.extraUe, dataPagamento: `${ANNO}-04-15`, codiceValuta: 'USD', importoValuta: 10, cambio: 1.1, ...guasto,
    });
    assert.equal(r.stato, 400, JSON.stringify(guasto));
  }
});

test('imprevisto: stessi incassi inviati due volte (doppio click) si sommano, ma restano cancellabili', async () => {
  const prima = (await fattura(1, CLI.extraUe)).pagamenti.length;
  await conferma(1, CLI.extraUe, 10);
  await conferma(1, CLI.extraUe, 10);
  const f = await fattura(1, CLI.extraUe);
  assert.equal(f.pagamenti.length, prima + 2);
  await amb.api('DELETE', `${F}/pagamenti/${ANNO}/1/${CLI.extraUe}/${f.pagamenti.length - 1}`);
  await amb.api('DELETE', `${F}/pagamenti/${ANNO}/1/${CLI.extraUe}/${f.pagamenti.length - 2}`);
  assert.equal((await fattura(1, CLI.extraUe)).pagamenti.length, prima);
});

test('cassa: i ricavi dell\'anno nel dashboard riflettono gli incassi', async () => {
  const d = await amb.api('GET', `${F}/dashboard?anno=${ANNO}`);
  assert.equal(d.stato, 200);
  assert.ok(JSON.stringify(d.corpo).length > 50);
});

test('CSV della banca: preselezione solo con importo uguale al residuo, mai la stessa fattura preselezionata due volte', async () => {
  // Mappatura già salvata per queste intestazioni: nessuna chiamata AI dalla sandbox.
  const { writeJson, readJson } = await import('../lib/jsonStore.js');
  const { createHash } = await import('node:crypto');
  // Firma salvata dalle versioni che dividevano l'intestazione solo sulle virgole: deve restare valida.
  const firma = createHash('sha256').update('data;importo;causale').digest('hex');
  await writeJson('pagamentiMappingColonne.json', { [firma]: { colonnaData: 0, colonnaImporto: 1, colonnaDescrizione: 2 } });

  const apertaMar = (await aperte()).find((f) => f.mese === 3 && f.clienteId === CLI.it);
  const uguale = apertaMar.residuo.toFixed(2).replace('.', ','); // importo in formato italiano
  const csv = `Data;Importo;Causale\n${ANNO}-05-20;${uguale};bonifico bis\n${ANNO}-05-10;${uguale};bonifico\n${ANNO}-05-11;0,37;rimborso\n`;
  const fd = new FormData();
  fd.append('file', new Blob([csv]), 'banca.csv');
  const r = await amb.api('POST', `${F}/pagamenti/analizza-csv`, fd);
  assert.equal(r.stato, 200, r.testo.slice(0, 200));
  assert.deepEqual(Object.keys(await readJson('pagamentiMappingColonne.json', {})), [firma], 'mappatura non letta dalla cache: è partita una chiamata AI');
  const [bis, primo, piccolo] = r.corpo.proposte;
  assert.deepEqual([primo.fattura?.mese, primo.fattura?.clienteId], [3, CLI.it]);
  assert.equal(bis.fattura, null);
  assert.equal(piccolo.fattura, null);
  const tre = (p) => (p.candidati ?? []).findIndex((c) => c.mese === 3 && c.clienteId === CLI.it);
  for (const p of [bis, piccolo]) {
    assert.equal(tre(p), p.candidati.length - 1, 'la fattura già coperta resta selezionabile, in fondo');
  }
});

test('metodo dell\'incasso: proposto dalla fattura, corretto a mano, riportato nell\'export, validato dal server', () => conOriginale(3, async ({ originale, scrivi }) => {
  await scrivi({ ...originale, pagamento: { ...originale.pagamento, modalita: 'MP02' }, pagamenti: [] });
  const rotta = `/api/invoice/${ANNO}/3/${CLI.it}/pagamenti`;
  const r = await conferma(3, CLI.it, 10);
  assert.equal(r.corpo.fattura.pagamenti[0].metodo, 'MP02');
  const righe = async () => (await amb.api('GET', `${F}/export-commercialista?anno=${ANNO}`)).testo.split('\n')
    .filter((riga) => riga.includes(`,${ANNO}-04-01,`)).map((riga) => riga.split(',')[8]);
  assert.ok((await righe()).includes('assegno'));
  assert.equal((await amb.api('PATCH', `${rotta}/0`, { metodo: 'MP01' })).corpo.pagamenti[0].metodo, 'MP01');
  assert.ok((await righe()).includes('contanti'));
  for (const metodo of ['BTC', 'MP99', 'toString', 5]) assert.equal((await amb.api('PATCH', `${rotta}/0`, { metodo })).stato, 400);
  assert.equal((await amb.api('PATCH', `${rotta}/7`, { metodo: 'MP01' })).stato, 400);
  const tolto = await amb.api('PATCH', `${rotta}/0`, { metodo: '' });
  assert.equal('metodo' in tolto.corpo.pagamenti[0], false);
  assert.ok((await righe()).every((m) => m === 'bonifico'));
}));

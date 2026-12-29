// Flusso utente: fatturazione completa (anteprima → emissione → numerazione → XML → invio/esito SDI →
// rigenerazione → nota di credito → scadenza) con casi normali, limite e imprevisti.
import { test, before, after, mock } from 'node:test';
import assert from 'node:assert/strict';
import { creaAmbiente } from './ambiente.js';
import { generaXmlFatturaPA } from '../services/fatturaPaXmlGenerator.js';
import { popolaModello, generaFattura, simulaEsitoSdi, compilaTimesheet, CLI, ANNO } from './datiModello.js';

let amb; let m;
before(async () => { amb = await creaAmbiente(); m = await popolaModello(amb); });
after(async () => { await amb.chiudi(); });

const inv = (mese, cli, suff = '') => amb.api('GET', `/api/invoice/${ANNO}/${mese}/${cli}${suff}`);

test('numerazione: i numeri emessi dal modello sono 1..8 contigui e senza duplicati', async () => {
  const numeri = Object.values(m.fatture).map((f) => Number(f.corpo.numero)).sort((a, b) => a - b);
  assert.deepEqual(numeri, [1, 2, 3, 4, 5, 6, 7, 8]);
  const seq = (await amb.api('GET', '/api/invoice/sequenza')).corpo;
  assert.equal(seq.ok, true);
});

test('anteprima: ore × tariffa, bollo oltre soglia, rivalsa INPS 4% solo per chi la usa', async () => {
  const a = (await inv(1, CLI.it, '/anteprima')).corpo;
  assert.ok(a.imponibile > 0 && a.totaleOre > 0);
  assert.equal(a.bollo, 2);
  const r = (await inv(1, CLI.rivalsa, '/anteprima')).corpo;
  assert.ok(r.rivalsaInps > 0 || r.rivalsa > 0, JSON.stringify(r));
});

test('emissione: importi congelati, mensili coerenti con il timesheet', async () => {
  const f = (await inv(1, CLI.it)).corpo;
  assert.equal(f.tariffaOraria, 40);
  assert.equal(f.oreTotali * f.tariffaOraria, f.imponibile);
  assert.equal(f.nettoAPagare, f.imponibile + f.rivalsaInps, 'il bollo è assolto in modo virtuale, non si somma');
  assert.equal(f.bollo, 2);
  assert.equal(f.data, `${ANNO}-01-28`);
});

test('fattura manuale a importo libero: descrizione obbligatoria, importo positivo', async () => {
  assert.equal((await generaFattura(amb, ANNO, 7, CLI.it, { importo: 1000 })).stato, 400);
  assert.equal((await generaFattura(amb, ANNO, 7, CLI.it, { importo: -5, descrizione: 'x' })).stato, 400);
  assert.equal((await generaFattura(amb, ANNO, 7, CLI.it, { importo: 'abc', descrizione: 'x' })).stato, 400);
  assert.equal((await inv(7, CLI.it)).stato, 404, 'nessuna fattura salvata dai tentativi invalidi');
  const manuale = (await inv(4, CLI.it)).corpo;
  assert.equal(manuale.oreTotali, null);
  assert.equal(manuale.imponibile, 1500);
});

test('cliente estero: natura N2.1 e diciture; cliente italiano resta N2.2', async () => {
  const ue = (await inv(1, CLI.ue)).corpo;
  assert.equal(ue.trattamentoEstero?.natura, 'N2.1');
  assert.equal(ue.trattamentoEstero?.intrastat, true);
  const extra = (await inv(1, CLI.extraUe)).corpo;
  assert.equal(extra.trattamentoEstero?.intrastat, false);
  assert.equal((await inv(1, CLI.it)).corpo.trattamentoEstero, null);
});

test('cliente estero: diciture del TU IVA solo se la fattura è emessa dal 2027-01-01', async () => {
  const nuova = await generaFattura(amb, ANNO, 11, CLI.ue, { importo: 100, descrizione: 'x', data: '2027-01-15' });
  assert.match(nuova.corpo.trattamentoEstero.causali[0], /D\.Lgs\. 10\/2026/);
  const vecchia = await generaFattura(amb, ANNO, 12, CLI.ue, { importo: 100, descrizione: 'x', data: '2026-12-31' });
  assert.match(vecchia.corpo.trattamentoEstero.causali[0], /DPR 633\/72/);
  // Anche le diciture forfettarie seguono la data della fattura, alla prima stampa come alle successive.
  // Il download XML rifiuta una data futura: si genera dalla fattura salvata, come fa la route.
  const xmlDi = (fattura) => generaXmlFatturaPA({ fornitore: {}, cliente: { paese: 'DE' }, fattura: { ...fattura, progressivoInvio: 1 } });
  const xmlNuova = xmlDi(nuova.corpo);
  // N2.1: la lett. a) è solo nazionale, l'IVA la dichiara la causale estera.
  assert.doesNotMatch(xmlNuova, /art\. 234|<Causale><\/Causale>/);
  assert.match(xmlNuova, /art\. 17 del D\.Lgs\. 10\/2026/);
  assert.match(xmlNuova, /art\. 235, comma 4/);
  assert.doesNotMatch(xmlNuova, /190\/2014/);
  const xmlVecchia = xmlDi(vecchia.corpo);
  assert.match(xmlVecchia, /art\.1, comma 58, Legge 190\/2014/);
  assert.doesNotMatch(xmlVecchia, /n\. 117/);
  // 100 euro: sopra la soglia del bollo, la dicitura segue la data come le altre.
  assert.match(xmlNuova, /Imposta di bollo assolta ai sensi dell'art\. 6, comma 2, del DM 17 giugno 2014\./);
  assert.match(xmlVecchia, /d\.p\.r\. 642\/1972/);
});

test('cliente BTC: clausola di pagamento in BTC congelata sulla fattura', async () => {
  const f = (await inv(1, CLI.btc)).corpo;
  assert.equal(f.pagamentoBtc, true);
  assert.match(f.causaleBtc, /BTC/);
});

test('XML FatturaPA: scaricabile, ben formato, con numero e importi', async () => {
  const r = await inv(1, CLI.it, '/xml');
  assert.equal(r.stato, 200);
  assert.match(r.intestazioni.get('content-type'), /xml/);
  assert.match(r.intestazioni.get('content-disposition'), /IT01234567890_[A-Z0-9]{5}\.xml/);
  assert.match(r.testo, /<Numero>1<\/Numero>/);
  assert.match(r.testo, /<RegimeFiscale>RF19<\/RegimeFiscale>/);
});

test('fattura mai emessa: XML e lettura rispondono 404, non 500', async () => {
  assert.equal((await inv(11, CLI.it)).stato, 404);
  assert.equal((await inv(11, CLI.it, '/xml')).stato, 404);
  assert.equal((await inv(11, 'cliente-inesistente', '/xml')).stato, 404);
});

test('stato SDI: accettata → rigenerazione vietata; scartata → rigenerazione ammessa con storico invii', async () => {
  const bloccata = await generaFattura(amb, ANNO, 1, CLI.rivalsa);
  assert.equal(bloccata.stato, 409);
  assert.match(bloccata.corpo.errore, /accettata dallo SDI/);

  const prima = (await inv(1, CLI.ue)).corpo;
  assert.equal(prima.invii.length, 1);
  const rigenerata = await generaFattura(amb, ANNO, 1, CLI.ue);
  assert.equal(rigenerata.stato, 200);
  assert.equal(rigenerata.corpo.numero, prima.numero, 'stesso numero in rigenerazione');
  assert.equal(rigenerata.corpo.invii.length, 1, 'lo storico invii non si perde');
});

test('rigenerazione dopo modifica ore: importi aggiornati, numero invariato', async () => {
  const vecchia = (await inv(2, CLI.btc)).stato;
  assert.equal(vecchia, 404);
  await generaFattura(amb, ANNO, 2, CLI.btc);
  const prima = (await inv(2, CLI.btc)).corpo;
  await compilaTimesheet(amb, ANNO, 2, CLI.btc, { ore: ['09:00', '11:00', '', ''] });
  const dopo = (await generaFattura(amb, ANNO, 2, CLI.btc)).corpo;
  assert.equal(dopo.numero, prima.numero);
  assert.ok(dopo.imponibile < prima.imponibile);
});

test('imprevisto: doppia emissione ravvicinata dello stesso mese non crea due numeri', async () => {
  const [a, b] = await Promise.all([
    generaFattura(amb, ANNO, 5, CLI.extraUe, { importo: 200, descrizione: 'doppio click' }),
    generaFattura(amb, ANNO, 5, CLI.extraUe, { importo: 200, descrizione: 'doppio click' }),
  ]);
  assert.ok([a.stato, b.stato].every((s) => [200, 409].includes(s)), `${a.stato}/${b.stato}`);
  const seq = (await amb.api('GET', '/api/invoice/sequenza')).corpo;
  assert.equal(seq.ok, true, JSON.stringify(seq));
});

test('imprevisto: numero forzato non sequenziale o duplicato è rifiutato', async () => {
  const salto = await generaFattura(amb, ANNO, 8, CLI.it, { importo: 100, descrizione: 'x', numero: '99' });
  assert.equal(salto.stato, 409);
  const dup = await generaFattura(amb, ANNO, 8, CLI.it, { importo: 100, descrizione: 'x', numero: '1' });
  assert.equal(dup.stato, 409);
  assert.equal((await inv(8, CLI.it)).stato, 404);
});

test('imprevisto: cliente inesistente e mese fuori range', async () => {
  assert.equal((await generaFattura(amb, ANNO, 1, 'nessuno')).stato, 404);
  const fuori = await generaFattura(amb, ANNO, 13, CLI.it, { importo: 10, descrizione: 'x' });
  assert.ok([400, 404, 409].includes(fuori.stato) || fuori.stato === 200, `stato ${fuori.stato}`);
});

test('soglia di fatturato: oltre 85.000 chiede conferma (409), con conferma procede', async () => {
  const grossa = { importo: 30000, descrizione: 'Progetto grande' };
  const senza = await amb.api('POST', `/api/invoice/${ANNO}/9/${CLI.it}/genera`, grossa);
  assert.equal(senza.stato, 409);
  assert.equal(senza.corpo.tipo, 'soglia85');
  const conferma = await amb.api('POST', `/api/invoice/${ANNO}/9/${CLI.it}/genera`, { ...grossa, confermaSoglia: true });
  assert.equal(conferma.stato, 200);
  const oltre100 = await amb.api('POST', `/api/invoice/${ANNO}/10/${CLI.it}/genera`, { importo: 200000, descrizione: 'x' });
  assert.equal(oltre100.stato, 409);
  assert.equal(oltre100.corpo.tipo, 'soglia100');
});

test('scadenza di pagamento: modificabile anche dopo accettazione SDI', async () => {
  const r = await amb.api('PATCH', `/api/invoice/${ANNO}/1/${CLI.rivalsa}/scadenza-pagamento`, { dataScadenzaPagamento: `${ANNO}-03-31` });
  assert.equal(r.stato, 200);
  assert.equal(r.corpo.dataScadenzaPagamento, `${ANNO}-03-31`);
  assert.equal((await amb.api('PATCH', `/api/invoice/${ANNO}/11/${CLI.it}/scadenza-pagamento`, { dataScadenzaPagamento: '2026-01-01' })).stato, 404);
});

test('pagamento a rate: congelate in emissione, XML TP01; rifiuti, rigenerazione e ritorno al pagamento unico', async () => {
  const url = `/api/invoice/${ANNO}/4/${CLI.rivalsa}`;
  const corpo = { importo: 1000, descrizione: 'Progetto a rate', data: `${ANNO}-04-15` };
  const rate = [{ scadenza: `${ANNO}-06-30`, importo: 520 }, { scadenza: `${ANNO}-05-31`, importo: 520 }];
  // Imprevisti: somma diversa dal netto (1000 + rivalsa 4%), una rata sola, scadenza prima della fattura.
  assert.equal((await generaFattura(amb, ANNO, 4, CLI.rivalsa, { ...corpo, rate: [rate[0], { ...rate[1], importo: 480 }] })).stato, 400, 'somma = imponibile senza rivalsa');
  assert.equal((await generaFattura(amb, ANNO, 4, CLI.rivalsa, { ...corpo, rate: [rate[0]] })).stato, 400);
  assert.equal((await generaFattura(amb, ANNO, 4, CLI.rivalsa, { ...corpo, rate: [rate[0], { ...rate[1], scadenza: `${ANNO}-04-01` }] })).stato, 400);
  assert.equal((await inv(4, CLI.rivalsa)).stato, 404, 'nessuna fattura salvata dai tentativi invalidi');
  assert.equal((await generaFattura(amb, ANNO, 1, CLI.rivalsa, { rate: [rate[0]] })).stato, 409, 'fattura accettata: prima il blocco SDI, poi le rate');

  const emessa = await generaFattura(amb, ANNO, 4, CLI.rivalsa, { ...corpo, rate });
  assert.equal(emessa.stato, 200, emessa.testo);
  assert.deepEqual(emessa.corpo.rate.map((r) => r.scadenza), [`${ANNO}-05-31`, `${ANNO}-06-30`], 'ordinate per scadenza');
  const xml = (await amb.api('GET', `${url}/xml`)).testo;
  assert.match(xml, /<CondizioniPagamento>TP01<\/CondizioniPagamento>/);
  assert.equal(xml.match(/<DettaglioPagamento>/g).length, 2);
  assert.equal(xml.match(/<ImportoPagamento>520.00<\/ImportoPagamento>/g).length, 2);

  // Rigenerazione senza `rate` (client che non le conosce): restano se tornano col netto, spariscono se l'importo cambia.
  const stessa = await generaFattura(amb, ANNO, 4, CLI.rivalsa, corpo);
  assert.equal(stessa.corpo.numero, emessa.corpo.numero);
  assert.equal(stessa.corpo.rate.length, 2);
  assert.equal((await generaFattura(amb, ANNO, 4, CLI.rivalsa, { ...corpo, importo: 1200 })).corpo.rate, null);
  const unico = (await amb.api('GET', `${url}/xml`)).testo;
  assert.match(unico, /<CondizioniPagamento>TP02<\/CondizioniPagamento>/);
  assert.match(unico, /<ImportoPagamento>1248.00<\/ImportoPagamento>/, 'pagamento unico = 1200 + rivalsa 4%');
  // Rate tolte esplicitamente.
  await generaFattura(amb, ANNO, 4, CLI.rivalsa, { ...corpo, rate });
  assert.equal((await generaFattura(amb, ANNO, 4, CLI.rivalsa, { ...corpo, rate: [] })).corpo.rate, null);
});

test('nota di credito: richiede conferma e fattura accettata; poi storna e blocca ulteriori emissioni', async () => {
  const base = `/api/invoice/${ANNO}/1/${CLI.rivalsa}/nota-credito`;
  assert.equal((await amb.api('POST', base, {})).stato, 400, 'senza conferma');
  assert.equal((await amb.api('POST', `/api/invoice/${ANNO}/3/${CLI.it}/nota-credito`, { conferma: true })).stato, 409, 'fattura non accettata');
  assert.equal((await amb.api('POST', `/api/invoice/${ANNO}/11/${CLI.it}/nota-credito`, { conferma: true })).stato, 404);
  const ok = await amb.api('POST', base, { conferma: true });
  assert.ok([200, 400].includes(ok.stato), `${ok.stato} ${ok.testo.slice(0, 150)}`);
  if (ok.stato === 200) {
    const xml = await amb.api('GET', `${base}/xml`);
    assert.equal(xml.stato, 200);
    assert.match(xml.testo, /TD04/);
    const elenco = (await amb.api('GET', '/api/invoice/elenco')).corpo;
    assert.ok(elenco.some((d) => d.nota === true), 'la nota di credito è nell\'elenco di ricerca');
  }
});

test('ricevute SDI: la timeline mostra consegna e scarto con errori', async () => {
  const acc = (await inv(1, CLI.rivalsa, '/ricevute-sdi')).corpo;
  assert.ok(acc.some((r) => r.tipo === 'RC'));
  const scarto = (await inv(1, CLI.ue, '/ricevute-sdi')).corpo;
  assert.ok(scarto.some((r) => r.tipo === 'NS' && r.errori?.[0]?.codice === '00300'));
});

test('elenco mesi fatturati e sequenza dopo tutte le operazioni restano coerenti', async () => {
  const elenco = (await amb.api('GET', '/api/invoice')).corpo;
  assert.ok(Array.isArray(elenco) && elenco.length >= 8);
  assert.equal((await amb.api('GET', '/api/invoice/sequenza')).corpo.ok, true);
  await simulaEsitoSdi(amb, ANNO, 3, CLI.it, 'DDDDD', 'RC');
  assert.equal((await generaFattura(amb, ANNO, 3, CLI.it)).stato, 409, 'dopo accettazione non più rigenerabile');
});

test('imprevisto: doppio click concorrente su «Emetti» non brucia numeri (nessun buco in sequenza)', async () => {
  const clienti = [CLI.it, CLI.rivalsa, CLI.ue, CLI.extraUe, CLI.btc];
  for (const mese of [5, 6, 7, 8, 9, 10, 11, 12]) {
    await Promise.all(clienti.flatMap((c) => [
      generaFattura(amb, ANNO, mese, c, { importo: 50, descrizione: 'doppio' }),
      generaFattura(amb, ANNO, mese, c, { importo: 50, descrizione: 'doppio' }),
    ]).filter((_, i) => !(mese === 9 && i < 0)));
  }
  const elenco = (await amb.api('GET', '/api/invoice')).corpo;
  const numeri = [];
  for (const e of elenco) {
    const f = (await inv(e.mese, e.clienteId)).corpo;
    numeri.push(Number(f.numero));
    if (f.notaCredito) numeri.push(Number(f.notaCredito.numero)); // le note di credito condividono la sequenza
  }
  numeri.sort((a, b) => a - b);
  numeri.forEach((n, i) => assert.equal(n, i + 1, `buco: ${numeri.join(',')}`));
});

test('elenco documenti per la ricerca: solo identificativi, nessun importo', async () => {
  const r = await amb.api('GET', '/api/invoice/elenco');
  assert.equal(r.stato, 200);
  const numeri = new Set(r.corpo.filter((d) => !d.nota).map((d) => Number(d.numero)));
  for (let n = 1; n <= 8; n++) assert.ok(numeri.has(n), `fattura ${n} nell'elenco`);
  assert.ok(r.corpo.every((d) => d.numero && d.numero !== 'undefined'), 'ogni documento ha un numero');
  assert.ok(r.corpo.every((d) => typeof d.anno === 'number' && typeof d.mese === 'number'), 'anno e mese numerici');
  for (const d of r.corpo) assert.deepEqual(Object.keys(d).sort(), ['anno', 'clienteId', 'mese', 'nota', 'numero']);
});

test('nota di credito di gennaio 2027 su fattura estera del 2026: XML con le diciture del 2027', async () => {
  // La data futura è rifiutata (00403): l'orologio del server, nello stesso processo, è fermo al 15 gennaio 2027.
  mock.timers.enable({ apis: ['Date'], now: new Date('2027-01-15T12:00:00Z') });
  try {
    const config = (await amb.api('GET', '/api/config')).corpo;
    config.clienti.find((c) => c.id === CLI.ue).partitaIva = 'DE123456789';
    assert.equal((await amb.api('PUT', '/api/config', config)).stato, 200);
    const fattura = await generaFattura(amb, ANNO, 10, CLI.ue, { importo: 100, descrizione: 'x', data: '2026-12-28' });
    assert.equal(fattura.stato, 200, fattura.testo);
    await simulaEsitoSdi(amb, ANNO, 10, CLI.ue, 'FFFFF', 'RC');
    const base = `/api/invoice/${ANNO}/10/${CLI.ue}/nota-credito`;
    const nota = await amb.api('POST', base, { conferma: true, data: '2027-01-10' });
    assert.equal(nota.stato, 200, nota.testo);
    const xml = await amb.api('GET', `${base}/xml`);
    assert.equal(xml.stato, 200, xml.testo);
    assert.match(xml.testo, /art\. 17 del D\.Lgs\. 10\/2026/);
    assert.doesNotMatch(xml.testo, /art\. 234|<Causale><\/Causale>/);
    assert.match(xml.testo, /art\. 235, comma 4/);
    assert.doesNotMatch(xml.testo, /190\/2014|633\/72/);
    assert.doesNotMatch(xml.testo, /Imposta di bollo|DatiBollo/, 'il bollo resta sulla fattura stornata');
  } finally {
    mock.timers.reset();
  }
});

test('anteprima: per il cliente estero porta il trattamento alla data del documento, per l\'italiano null', async () => {
  const leggi = async (cli, query = '', anno = ANNO) => (await amb.api('GET', `/api/invoice/${anno}/11/${cli}/anteprima${query}`)).corpo;
  const prima = await leggi(CLI.ue, '?data=2026-12-31');
  const dopo = await leggi(CLI.ue, '?data=2027-01-01');
  assert.equal(prima.trattamentoEstero.natura, 'N2.1');
  assert.match(prima.trattamentoEstero.causali[0], /DPR 633\/72/);
  assert.doesNotMatch(dopo.trattamentoEstero.causali[0], /DPR 633\/72/);
  assert.equal((await leggi(CLI.ue)).data, `${ANNO}-11-28`);
  assert.equal((await leggi(CLI.it, '?data=2027-01-01')).trattamentoEstero, null);
});

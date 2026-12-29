// Flusso utente: piano F24 e prospetto della dichiarazione visti a gennaio 2027 (anno 2026 chiuso, 2027 aperto),
// con le sole regole 2026 pubblicate. Crediti, acconti INPS registrati o stimati, avvisi, F24 con compensazione.
import { test, before, after, mock } from 'node:test';
import assert from 'node:assert/strict';
import { inflateSync } from 'node:zlib';
import { creaAmbiente } from './ambiente.js';
import { popolaModello, generaFattura, CLI } from './datiModello.js';

const F = '/api/forfettario';
let amb, store;
before(async () => {
  mock.timers.enable({ apis: ['Date'], now: new Date('2027-01-05T10:00:00Z') });
  amb = await creaAmbiente({ extra: ['regoleFiscali'] });
  store = await import('../lib/jsonStore.js');
  await popolaModello(amb);
  assert.equal((await amb.api('POST', '/api/regole-fiscali/2026/conferma')).stato, 200);
});
after(async () => { mock.timers.reset(); await amb.chiudi(); });

const get = async (p) => { const r = await amb.api('GET', F + p); assert.equal(r.stato, 200, r.testo.slice(0, 200)); return r.corpo; };
const piano = (anno) => get(`/versamenti-stimati?anno=${anno}`);
const versa = async (corpo) => { const r = await amb.api('POST', `${F}/versamenti`, corpo); assert.equal(r.stato, 201, r.testo); return r.corpo; };
const togli = (v) => amb.api('DELETE', `${F}/versamenti/${v.id}`);
const righe = (p) => p.scadenze.flatMap((s) => s.righe);
const somma = (l) => Number(l.reduce((s, r) => s + r.importo, 0).toFixed(2));
// Testi disegnati nel PDF (stringhe esadecimali nei flussi compressi), per controllare gli importi stampati.
const testiPdf = (buffer) => [...buffer.toString('latin1').matchAll(/stream\r?\n([\s\S]*?)\r?\nendstream/g)]
  .flatMap(([, dati]) => { try { return [...inflateSync(Buffer.from(dati, 'latin1')).toString('latin1').matchAll(/<([0-9A-F]+)> Tj/g)]; } catch { return []; } })
  .map(([, hex]) => Buffer.from(hex, 'hex').toString('latin1'));
const rigo = (prospetto, nome) => prospetto.righe.find((r) => r.rigo === nome).valore;
const conAvviso = (p, re) => assert.ok(p.avvisi.some((a) => re.test(a)), `manca ${re}: ${p.avvisi.join(' | ')}`);

test('anno appena iniziato: nessun credito, nessuna scadenza, avvisi con l\'anno giusto', async () => {
  const p = await piano(2027);
  assert.deepEqual([p.crediti, p.scadenze], [[], []]);
  conAvviso(p, /^Acconti imposta 2027 non registrati/);
  // Il pacchetto 2027 è incluso ma non confermato: valgono le regole 2026 e lo si dice.
  conAvviso(p, /^Regole fiscali 2027 non ancora confermate\. Si usano quelle del 2026\./);
  assert.ok(!p.avvisi.some((a) => /non ancora pubblicate|2026 non registrati/.test(a)));
  // Anche con acconti registrati: ad anno aperto l'imposta è parziale.
  const v = [await versa({ data: '2027-01-04', tipo: 'Imposta sostitutiva', importo: 900, codice: '1790' }),
    await versa({ data: '2027-01-04', tipo: 'INPS', importo: 900, codice: 'PXX', annoRiferimento: 2027 })];
  assert.deepEqual((await piano(2027)).crediti, []);
  for (const x of v) await togli(x);
});

test('righe senza maggiorazione che sommano al totale; maggiorazione a parte, nel piano e nel PDF', async (t) => {
  const config = (await amb.api('GET', '/api/config')).corpo;
  t.after(() => amb.api('PUT', '/api/config', config));
  for (const rateSaldo of [1, 3]) {
    assert.equal((await amb.api('PUT', `${F}/versamenti-stimati/rate-saldo`, { rateSaldo })).stato, 200);
    const { scadenze } = await piano(2026);
    assert.equal(scadenze.length, rateSaldo + 1);
    for (const s of scadenze) {
      assert.equal(somma(s.righe), s.totale);
      assert.ok(s.righe.every((r) => !r.maggiorazione));
      if (s.isNovembre) {
        assert.equal(s.righeConMaggiorazione, undefined);
        continue;
      }
      assert.equal(somma(s.righeConMaggiorazione), s.totaleConMaggiorazione);
      assert.ok(s.totaleConMaggiorazione > s.totale);
    }
  }

  const { scadenze } = await piano(2026);
  const url = `${F}/versamenti-stimati/2026/f24`;
  const prima = scadenze[0].righe.findIndex((r) => r.sezione === 'erario');
  const stampato = (r) => Math.trunc(r.importo).toLocaleString('it-IT', { useGrouping: 'always' });
  const [base, con] = [scadenze[0].righe[prima], scadenze[0].righeConMaggiorazione[prima]];
  assert.notEqual(stampato(base), stampato(con), 'i due importi si distinguono nel PDF');
  for (const [query, riga, altra, nome] of [['', base, con, 'F24-2026-scad1.pdf'], ['?maggiorazione=1', con, base, 'F24-2026-scad1-maggiorazione.pdf']]) {
    const r = await amb.api('GET', `${url}/0/pdf${query}`);
    assert.equal(r.stato, 200);
    assert.ok(r.intestazioni.get('content-disposition').includes(`"${nome}"`));
    const testi = testiPdf(r.buffer);
    assert.ok(testi.includes(stampato(riga)), `${query}: manca ${stampato(riga)}`);
    assert.ok(!testi.includes(stampato(altra)), `${query}: c'è ${stampato(altra)}`);
  }
  for (const q of ['0/pdf?maggiorazione=2', '0/pdf?maggiorazione=', '0/pdf?maggiorazione=1&maggiorazione=1', `${scadenze.length - 1}/pdf?maggiorazione=1`]) {
    assert.equal((await amb.api('GET', `${url}/${q}`)).stato, 400, q);
  }
});

test('acconti INPS dell\'anno dopo: due metà che sommano al totale', async () => {
  const p = await piano(2026);
  const acconti = righe(p).filter((r) => r.codice === 'PXX' && r.annoRiferimento === 2027).map((r) => r.importo);
  assert.deepEqual(acconti, [582.72, 582.71]);
  assert.equal(p._dettagli.accontoInpsTotaleN1, 1165.43);
});

test('acconti INPS registrati: 0, 1, 2 e record vecchi; piano e prospetto usano la stessa somma', async () => {
  const controlla = async (saldoAtteso, accontiAttesi, avviso) => {
    const [p, d] = [await piano(2026), await get('/dichiarazione?anno=2026')];
    const saldo = righe(p).find((r) => r.codice === 'PXX' && r.annoRiferimento === 2026)?.importo ?? 0;
    assert.equal(saldo, saldoAtteso);
    assert.equal(rigo(d, 'RR5.16'), accontiAttesi);
    assert.equal(rigo(d, 'RR7'), saldo);
    assert.equal(rigo(d, 'RR8.1'), p.crediti.find((c) => c.sezione === 'inps')?.importo ?? 0);
    conAvviso(p, avviso);
    conAvviso(d, avviso);
    return p;
  };
  // Il modello ha un INPS di 300 € senza anno: non conta tra gli acconti, resta nei contributi dedotti.
  const dedotti = async () => (await get('/dashboard?anno=2026')).cassa.contributiDedotti;
  assert.equal(await dedotti(), 300);
  await controlla(1457, 0, /INPS 2026 stimati/);
  const uno = await versa({ data: '2026-06-30', tipo: 'INPS', importo: 400.5, codice: 'PXX', annoRiferimento: 2026 });
  assert.equal(uno.annoRiferimento, 2026);
  assert.equal(await dedotti(), 700.5);
  await controlla(1056, 401, /INPS 2026 registrati: 400,50 €/); // 50 centesimi: stesso arrotondamento nei due calcoli
  const due = await versa({ data: '2026-11-30', tipo: 'INPS', importo: 400, codice: 'PXX', annoRiferimento: 2026 });
  await controlla(656, 801, /INPS 2026 registrati: 800,50 €/);
  const saldoPrima = await versa({ data: '2026-06-30', tipo: 'INPS', importo: 999, codice: 'PXX', annoRiferimento: 2025 });
  await controlla(656, 801, /800,50 €/);
  const troppo = await versa({ data: '2026-11-30', tipo: 'INPS', importo: 1000, codice: 'P10', annoRiferimento: 2026 });
  const p = await controlla(0, 1801, /1\.?800,50 €/);
  assert.deepEqual(p.crediti.filter((c) => c.sezione === 'inps').map((c) => c.importo), [344], 'eccedenza davvero versata, anno chiuso');
  for (const x of [uno, due, saldoPrima, troppo]) await togli(x);
});

test('anno di riferimento non valido rifiutato; vuoto accettato e non salvato', async () => {
  const base = { data: '2026-06-30', tipo: 'INPS', importo: 10 };
  for (const annoRiferimento of ['abc', 1999, 2026.5, 20260]) assert.equal((await amb.api('POST', `${F}/versamenti`, { ...base, annoRiferimento })).stato, 400, String(annoRiferimento));
  const v = await versa({ ...base, annoRiferimento: '' });
  assert.equal('annoRiferimento' in v, false);
  await togli(v);
});

test('eccedenza d\'imposta: credito solo con acconti registrati; con acconti stimati solo avviso, mai in compensazione', async () => {
  const v = await versa({ data: '2026-11-30', tipo: 'Imposta sostitutiva', importo: 1000, codice: '1791' });
  assert.deepEqual((await piano(2026)).crediti, [{ sezione: 'erario', importo: 707, descrizione: 'Saldo 2026 a credito (acconti > imposta)' }]);
  await togli(v);

  // Stima di ripiego: ricavi alti nel 2025, nessun acconto registrato nel 2026.
  const originali = await store.readJson('f24Versamenti.json');
  await store.writeJson('f24Versamenti.json', originali.filter((x) => x.codice !== '1790'));
  assert.equal((await generaFattura(amb, 2025, 5, CLI.it, { importo: 40000, descrizione: 'Prova', data: '2025-05-31' })).stato, 200);
  assert.ok((await amb.api('POST', `${F}/pagamenti/conferma`, { anno: 2025, mese: 5, clienteId: CLI.it, dataPagamento: '2025-06-10', importo: 40000 })).stato < 300);
  const p = await piano(2026);
  assert.ok(p._dettagli.saldoImposta < 0 && p._dettagli.saldoInps < 0, 'la stima dà un\'eccedenza');
  assert.deepEqual(p.crediti, []);
  conAvviso(p, /^Saldo 2026 a credito .* solo stimati, non utilizzabili/);
  conAvviso(p, /^Saldo INPS 2026 a credito.* solo stimati, non utilizzabili/);
  // F24 con compensazione: attinge solo ai crediti registrati a mano (nessuno), le righe restano quelle del piano.
  const r = await amb.api('POST', `${F}/f24/con-compensazione`, { anno: 2026, indice: 0 });
  assert.equal(r.stato, 201);
  assert.deepEqual(r.corpo.righe, p.scadenze[0].righe);
  assert.ok(r.corpo.righe.every((x) => x.importo > 0 && !x.creditoId));
  assert.deepEqual(await get('/crediti'), []);
  await store.writeJson('f24Versamenti.json', originali);
});

test('F24 già salvati: nessun ricalcolo li riscrive', async () => {
  const vecchio = { id: 'f24-vecchio', tipo: 'F24 2026', dataPagamento: '2027-06-30', stato: 'da_pagare', pagatoIl: null, annullabileEntro: null,
    righe: [{ sezione: 'inps', codice: 'PXX', annoRiferimento: 2027, importo: 466.17 }] };
  await store.writeJson('f24.json', [vecchio]);
  await piano(2026);
  await piano(2027);
  assert.deepEqual(await get('/f24'), [vecchio]);
});

test('aliquote INPS diverse nei due anni: gli acconti 2027 stimati nel piano 2027 sono quelli chiesti dal piano 2026', async (t) => {
  const r2026 = await store.readJson('regole-attive/2026.json');
  await store.writeJson('regole-attive/2027.json', { ...r2026, anno: 2027, inpsGestioneSeparata: { ...r2026.inpsGestioneSeparata, aliquota: 30 } });
  t.after(async () => { const { rm } = await import('node:fs/promises'); await rm(`${amb.dati}/regole-attive/2027.json`); });
  const [p26, p27] = [await piano(2026), await piano(2027)];
  const chiesti = p26._dettagli.accontoInpsTotaleN1;
  const inps27 = 0; // nessun incasso nel 2027
  const stimati = inps27 - p27._dettagli.saldoInps;
  assert.ok(Math.abs(stimati - chiesti) <= 1, `chiesti ${chiesti}, stimati ${stimati} (solo arrotondamento all'euro)`);
  // Con l'aliquota 2026 sarebbero stati il 13% in meno.
  assert.ok(chiesti > 1165.43 * 1.1);
});

test('regole 2027 diverse: l\'imposta 2026 non si muove; solo gli acconti INPS 2027 usano aliquota e massimale 2027', async (t) => {
  const prima = await piano(2026);
  const r2026 = await store.readJson('regole-attive/2026.json');
  await store.writeJson('regole-attive/2027.json', { ...r2026, anno: 2027,
    forfettario: { ...r2026.forfettario, aliquotaOrdinaria: 20 },
    inpsGestioneSeparata: { ...r2026.inpsGestioneSeparata, aliquota: 30, massimale: 4000 } });
  t.after(async () => { const { rm } = await import('node:fs/promises'); await rm(`${amb.dati}/regole-attive/2027.json`); });
  const [p26, p27] = [await piano(2026), await piano(2027)];
  assert.ok(prima._dettagli.impostaN > 0);
  for (const k of ['impostaN', 'impostaNm1', 'saldoImposta', 'accontoTotaleN1', 'saldoInps']) assert.equal(p26._dettagli[k], prima._dettagli[k], k);
  assert.equal(p27._dettagli.impostaNm1, prima._dettagli.impostaN, 'imposta 2026 con l\'aliquota 2026');
  // Acconti INPS 2027 stimati: reddito 2026 (oltre il massimale) con aliquota e massimale 2027 (Circ. INPS 8/2026 §4.2).
  assert.equal(p27._dettagli.saldoInps, -960); // 80% di 4.000 x 30%, incassi 2027 assenti
  assert.equal(rigo(await get('/dichiarazione?anno=2027'), 'RR5.16'), 960, 'il prospetto usa la stessa stima');
});

// Lascia un incasso per anno: con coefficiente 100 l'imposta è il 15% dell'importo.
async function soloIncassi(t, incassi) {
  const config = (await amb.api('GET', '/api/config')).corpo;
  const versamenti = await store.readJson('f24Versamenti.json');
  const movimenti = await store.readJson('movimentiBtc.json', null);
  const { listMesiFatturati } = await import('../services/invoiceService.js');
  const chiavi = (await listMesiFatturati()).map((c) => `invoices/${c.anno}-${String(c.mese).padStart(2, '0')}-${c.clienteId}.json`);
  const fatture = await Promise.all(chiavi.map((k) => store.readJson(k)));
  t.after(async () => {
    await amb.api('PUT', '/api/config', { forfettario: config.forfettario });
    await store.writeJson('f24Versamenti.json', versamenti);
    if (movimenti) await store.writeJson('movimentiBtc.json', movimenti);
    for (const [i, k] of chiavi.entries()) await store.writeJson(k, fatture[i]);
  });
  assert.equal((await amb.api('PUT', '/api/config', { forfettario: { ...config.forfettario, coefficenteRedditivita: 100 } })).stato, 200);
  await store.writeJson('f24Versamenti.json', []);
  for (const [i, k] of chiavi.entries()) {
    const pagamenti = incassi[i] ? [{ data: incassi[i][0], importo: incassi[i][1] }] : [];
    await store.writeJson(k, { ...fatture[i], pagamenti, dataPagamento: incassi[i]?.[0] ?? null });
  }
}

test('maggiorazione nulla a giugno (solo INPS piccola, sotto il minimo DPPI): PDF maggiorato rifiutato', async (t) => {
  await soloIncassi(t, [['2026-06-10', 300]]);
  await store.writeJson('f24Versamenti.json', [{ id: 'acc', data: '2026-11-30', tipo: 'Imposta sostitutiva', importo: 45, codice: '1791' }]);
  await store.writeJson('movimentiBtc.json', []);
  const [giugno] = (await piano(2026)).scadenze;
  assert.ok(giugno.righe.every((r) => r.sezione === 'inps'));
  assert.equal(giugno.totaleConMaggiorazione, giugno.totale);
  assert.equal((await amb.api('GET', `${F}/versamenti-stimati/2026/f24/0/pdf?maggiorazione=1`)).stato, 400);
  assert.equal((await amb.api('GET', `${F}/versamenti-stimati/2026/f24/0/pdf`)).stato, 200);
});

const accontiImposta = (p) => righe(p).filter((r) => ['1790', '1791'].includes(r.codice) && r.annoRiferimento === 2027).map((r) => [r.codice, r.importo - (r.maggiorazione ?? 0)]);

test('soglie degli acconti d\'imposta: piano e dashboard concordano', async (t) => {
  const casi = [
    [343, 51, []], // 51,45 €
    [344, 52, [['1791', 52]]],
    [687, 103, [['1791', 103]]],
    [1374, 206, [['1791', 206]]],
    [1380, 207, [['1790', 103.5], ['1791', 103.5]]],
  ];
  for (const [ricavi, imposta, attesi] of casi) {
    await t.test(`imposta ${imposta} €`, async (tt) => {
      await soloIncassi(tt, [['2026-06-10', ricavi]]);
      const p = await piano(2026);
      assert.equal(p._dettagli.impostaN, imposta);
      assert.deepEqual(accontiImposta(p), attesi);
      const d = await get('/dashboard?anno=2026');
      assert.equal(d.accontoStimato > 0, attesi.length > 0);
    });
  }
});

test('imposta 2025 sotto 52 €: nessun acconto 2026 stimato, il saldo è tutta l\'imposta', async (t) => {
  await soloIncassi(t, [['2026-06-10', 1000], ['2025-06-10', 267]]); // 2025: 40 €
  const p = await piano(2026);
  assert.equal(p._dettagli.impostaNm1, 40);
  assert.equal(p._dettagli.saldoImposta, 150);
});

test('F24 con compensazione parziale e totale: righe, saldo MCP, versamenti registrati, import dal Cassetto', async (t) => {
  const { proiettaF24 } = await import('../services/mcpService.js');
  const originali = {};
  for (const f of ['f24.json', 'f24Versamenti.json', 'crediti.json']) originali[f] = await store.readJson(f, []);
  t.after(async () => { for (const [f, v] of Object.entries(originali)) await store.writeJson(f, v); });
  await store.writeJson('f24Versamenti.json', []);
  const debito = somma((await piano(2026)).scadenze[0].righe);

  for (const credito of [100, debito]) {
    await t.test(`credito ${credito} €`, async () => {
      await store.writeJson('f24.json', []);
      await store.writeJson('f24Versamenti.json', []);
      // Un solo credito a registro: verticale sul primo tributo, il resto in orizzontale sugli altri.
      await store.writeJson('crediti.json', []);
      const scadenza = (await piano(2026)).scadenze[0];
      const [primo] = scadenza.righe;
      assert.equal((await amb.api('POST', `${F}/crediti`, { sezione: primo.sezione, codice: primo.codice, annoRiferimento: 2025, importo: credito })).stato, 201);
      const r = await amb.api('POST', `${F}/f24/con-compensazione`, { anno: 2026, indice: 0 });
      assert.equal(r.stato, 201, r.testo);
      const saldo = Number((debito - credito).toFixed(2));
      assert.deepEqual(r.corpo.righe.filter((x) => x.importo > 0), scadenza.righe);
      assert.equal(somma(r.corpo.righe), saldo);
      assert.equal(r.corpo.f24AZero, saldo === 0);
      assert.equal(proiettaF24([r.corpo]).f24[0].totale, saldo);
      assert.equal((await amb.api('PATCH', `${F}/f24/${r.corpo.id}/stato`, { stato: 'pagato' })).stato, 200);
      assert.equal(somma(await store.readJson('f24Versamenti.json')), debito);
      // Il saldo incollato dal Cassetto Fiscale non si registra una seconda volta.
      if (saldo > 0) {
        const [a, m, g] = r.corpo.dataPagamento.split('-');
        const imp = await amb.api('POST', `${F}/versamenti/importa-testo`, { testo: `${g}/${m}/${a} 2027000000001 ${saldo.toLocaleString('it-IT', { minimumFractionDigits: 2, useGrouping: false })} €` });
        assert.equal(imp.stato, 200, imp.testo);
        assert.equal(somma(await store.readJson('f24Versamenti.json')), debito);
      }
    });
  }
});

test('capodanno: l\'anno è chiuso quando è gennaio a Roma, anche se in UTC è ancora dicembre', async (t) => {
  const fuso = process.env.TZ;
  const originali = await store.readJson('f24Versamenti.json');
  process.env.TZ = 'UTC';
  mock.timers.setTime(Date.parse('2026-12-31T23:30:00Z'));
  t.after(async () => {
    if (fuso === undefined) delete process.env.TZ; else process.env.TZ = fuso;
    mock.timers.setTime(Date.parse('2027-01-05T10:00:00Z'));
    await store.writeJson('f24Versamenti.json', originali);
  });
  await versa({ data: '2026-11-30', tipo: 'Imposta sostitutiva', importo: 5000, codice: '1791' });
  assert.ok((await piano(2026)).crediti.some((c) => c.sezione === 'erario'));
});

test('versamento del 1° gennaio: conta nell\'anno scritto nella data, qualunque sia il fuso', async (t) => {
  const { listVersamenti, accontiInpsVersati, contributiInpsVersati } = await import('../services/versamentiF24Service.js');
  const fuso = process.env.TZ;
  const originali = await store.readJson('f24Versamenti.json');
  process.env.TZ = 'America/New_York';
  t.after(async () => {
    if (fuso === undefined) delete process.env.TZ; else process.env.TZ = fuso;
    await store.writeJson('f24Versamenti.json', originali);
  });
  const v = { data: '2026-01-01', tipo: 'INPS', importo: 10, codice: 'PXX', annoRiferimento: 2026 };
  await store.writeJson('f24Versamenti.json', [v]);
  assert.equal((await listVersamenti(2026)).length, 1);
  assert.equal(accontiInpsVersati([v], 2026), 10);
  assert.equal(contributiInpsVersati([v], 2026), 10);
});

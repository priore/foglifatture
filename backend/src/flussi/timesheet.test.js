// Flusso utente: timesheet mensile (compilazione, modifica, azzeramento, export) con casi normali,
// limite (febbraio bisestile, mese a 31 giorni) e imprevisti (orari incompleti/invertiti, stati strani).
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { creaAmbiente } from './ambiente.js';
import { popolaModello, compilaTimesheet, CLI } from './datiModello.js';

let amb;
before(async () => { amb = await creaAmbiente(); await popolaModello(amb); });
after(async () => { await amb.chiudi(); });

const get = (a, m, c = CLI.it) => amb.api('GET', `/api/timesheet/${a}/${m}/${c}`);
const put = (a, m, c, giorni) => amb.api('PUT', `/api/timesheet/${a}/${m}/${c}`, { giorni });

test('mese mai aperto: griglia vuota con tanti giorni quanti ne ha il mese', async () => {
  const feb2028 = (await get(2028, 2)).corpo;       // bisestile
  assert.equal(feb2028.giorni.length, 29);
  assert.equal((await get(2027, 2)).corpo.giorni.length, 28);
  assert.equal((await get(2026, 12)).corpo.giorni.length, 31);
  assert.equal(feb2028.riepilogo.totaleOreDecimale, 0);
  // aprire un mese non lo salva su disco
  assert.ok(!(await amb.api('GET', '/api/timesheet')).corpo.some((t) => t.anno === 2028));
});

test('compilazione: 8 ore per giorno feriale, totale e conteggio giorni coerenti', async () => {
  const t = (await get(2026, 1)).corpo;
  const feriali = t.giorni.filter((g) => !['Sabato', 'Domenica'].includes(g.nomeGiorno)).length;
  assert.equal(t.riepilogo.totaleOreDecimale, feriali * 8);
  assert.equal(t.riepilogo.giorniLavorati, feriali);
});

test('stati di assenza: ferie e malattia non contano ore', async () => {
  const t = (await get(2026, 3)).corpo;
  assert.equal(t.giorni[9].stato, 'Ferie');
  assert.equal(t.riepilogo.oreGiornaliere[9].ore, 0);
  assert.ok(t.riepilogo.conteggioStati);
});

test('modifica: cambiare un giorno aggiorna il totale; riscrivere tutto sovrascrive', async () => {
  const t = (await get(2026, 5)).corpo;
  const giorni = t.giorni.map((g) => (g.giorno === 4 ? { ...g, inizioMattina: '08:00', fineMattina: '12:30', inizioPomeriggio: '', finePomeriggio: '' } : g));
  const r = await put(2026, 5, CLI.it, giorni);
  assert.equal(r.stato, 200);
  assert.equal(r.corpo.riepilogo.oreGiornaliere[3].ore, 4.5);
  const azzerato = await put(2026, 5, CLI.it, t.giorni);
  assert.equal(azzerato.corpo.riepilogo.totaleOreDecimale, 0);
});

test('timesheet separati per cliente e per mese', async () => {
  const a = (await get(2026, 1, CLI.it)).corpo.riepilogo.totaleOreDecimale;
  await compilaTimesheet(amb, 2026, 1, CLI.it, { ore: ['10:00', '12:00', '', ''] });
  const dopo = (await get(2026, 1, CLI.it)).corpo.riepilogo.totaleOreDecimale;
  assert.ok(dopo < a);
  assert.equal((await get(2026, 2, CLI.it)).corpo.riepilogo.totaleOreDecimale > 0, true);
  assert.equal((await get(2026, 1, CLI.btc)).corpo.riepilogo.totaleOreDecimale, a);
});

test('imprevisto: orari incompleti, invertiti o non validi non mandano in errore il server', async () => {
  const t = (await get(2026, 6)).corpo;
  const sporchi = t.giorni.map((g, i) => {
    if (i === 0) return { ...g, inizioMattina: '09:00' };                          // fine mancante
    if (i === 1) return { ...g, inizioMattina: '18:00', fineMattina: '09:00' };    // invertito
    if (i === 2) return { ...g, inizioMattina: 'xx', fineMattina: '99:99' };       // spazzatura
    if (i === 3) return { ...g, stato: 'StatoInventato', note: '<script>alert(1)</script>' };
    return g;
  });
  const r = await put(2026, 6, CLI.it, sporchi);
  assert.equal(r.stato, 200);
  assert.ok(Number.isFinite(r.corpo.riepilogo.totaleOreDecimale));
  assert.ok(r.corpo.riepilogo.oreGiornaliere.every((g) => Number.isFinite(g.ore) && g.ore >= 0));
});

test('imprevisto: PUT senza giorni o con tipo sbagliato è rifiutato o gestito senza corrompere il mese', async () => {
  const prima = (await get(2026, 1)).corpo;
  for (const corpo of [{}, { giorni: 'x' }, { giorni: null }, { giorni: [null] }, { giorni: [1, 2] }, { giorni: {} }]) {
    const r = await amb.api('PUT', '/api/timesheet/2026/1/' + CLI.it, corpo);
    assert.equal(r.stato, 400, JSON.stringify(corpo));
  }
  assert.deepEqual((await get(2026, 1)).corpo.giorni, prima.giorni);
});

test('export VMS: CSV scaricabile con una riga per giorno compilato', async () => {
  const r = await amb.api('GET', `/api/timesheet/2026/2/${CLI.it}/export-vms`);
  assert.equal(r.stato, 200);
  assert.match(r.intestazioni.get('content-disposition'), /timesheet-2026-02\.csv/);
  assert.ok(r.testo.split('\n').length > 5);
});

test('elenco mesi disponibili riflette i timesheet salvati', async () => {
  const lista = (await amb.api('GET', '/api/timesheet')).corpo;
  assert.ok(lista.some((t) => t.anno === 2026 && t.mese === 3 && t.clienteId === CLI.it));
  assert.deepEqual(lista.map((t) => t.chiave), [...lista.map((t) => t.chiave)].sort());
});

test('parametri sbagliati (anno, mese, cliente con ../): 400 e nessun file scritto fuori posto', async () => {
  const { readdir } = await import('node:fs/promises');
  const prima = (await readdir(amb.dati, { recursive: true })).sort();
  const primaRadice = (await readdir(amb.radice)).sort(); // la cartella sopra i dati: qui finirebbe una scrittura fuori posto
  const giorni = [{ giorno: 1 }];
  for (const p of ['abc/3/x', '2026/13/x', '2026/0/x', '99999/3/x', '2026/3/..%2F..%2F..%2Fescape', '2026/3/..%2Fdentro', '2026/3/a%2Fb']) {
    assert.equal((await amb.api('PUT', `/api/timesheet/${p}`, { giorni })).stato, 400, `PUT ${p}`);
    assert.equal((await amb.api('GET', `/api/timesheet/${p}`)).stato, 400, `GET ${p}`);
  }
  assert.deepEqual((await readdir(amb.dati, { recursive: true })).sort(), prima);
  assert.deepEqual((await readdir(amb.radice)).sort(), primaRadice);
});

test('jsonStore: nessuna chiave risolve fuori dalla cartella dati (difesa in profondità)', async () => {
  const { readJson, writeJson } = await import('../lib/jsonStore.js');
  await assert.rejects(readJson('../fuori.json'), { status: 400 });
  await assert.rejects(writeJson('timesheets/../../fuori.json', {}), { status: 400 });
  await assert.rejects(readJson('invoices/2026-03-../../../../x.json'), { status: 400 });
});

test('revisione: l\'app salva, Siri scrive senza revisione, il salvataggio con la revisione vecchia è rifiutato', async () => {
  const url = `/api/timesheet/2029/4/${CLI.it}`;
  const salva = (corpo) => amb.api('PUT', url, corpo);
  const vuoto = (await amb.api('GET', url)).corpo;
  assert.equal(vuoto.rev, 0);
  const giorni = (inizio) => vuoto.giorni.map((g) => (g.giorno === 3 ? { ...g, inizioMattina: inizio, fineMattina: '13:00' } : g));
  const app = await salva({ giorni: giorni('09:00'), rev: 0 });
  assert.equal(app.stato, 200);
  assert.equal(app.corpo.rev, 1);
  const siri = await salva({ giorni: giorni('08:00') });
  assert.equal(siri.corpo.rev, 2);
  const vecchia = await salva({ giorni: giorni('10:00'), rev: 1 });
  assert.equal(vecchia.stato, 409);
  assert.equal(vecchia.corpo.codice, 'timesheet-conflitto');
  assert.equal(vecchia.corpo.attuale.rev, 2);
  assert.equal(vecchia.corpo.attuale.riepilogo.totaleOreDecimale, 5);
  for (const rev of [-1, 1.5, '2', null]) assert.equal((await salva({ giorni: giorni('11:00'), rev })).stato, 400, `rev ${rev}`);
  assert.equal((await amb.api('GET', url)).corpo.giorni[2].inizioMattina, '08:00', 'dopo rifiuti il file è invariato');
  assert.equal((await salva({ giorni: giorni('10:00'), rev: 2 })).corpo.rev, 3);
  // mese senza file ma con una revisione attesa: conflitto senza «attuale»
  const assente = await amb.api('PUT', `/api/timesheet/2029/5/${CLI.it}`, { giorni: [], rev: 3 });
  assert.equal(assente.stato, 409);
  assert.equal(assente.corpo.attuale, undefined);
});

test('due scritture concorrenti con la stessa revisione: una passa, l\'altra va in conflitto e il file resta della prima', async () => {
  const url = `/api/timesheet/2029/6/${CLI.it}`;
  const vuoto = (await amb.api('GET', url)).corpo;
  const giorni = (inizio) => vuoto.giorni.map((g) => (g.giorno === 1 ? { ...g, inizioMattina: inizio, fineMattina: '13:00' } : g));
  const inviate = ['08:00', '10:00'];
  const esiti = await Promise.all(inviate.map((i) => amb.api('PUT', url, { giorni: giorni(i), rev: 0 })));
  assert.deepEqual(esiti.map((r) => r.stato).sort(), [200, 409]);
  const salvato = (await amb.api('GET', url)).corpo;
  assert.equal(salvato.rev, 1);
  assert.equal(salvato.giorni[0].inizioMattina, inviate[esiti.findIndex((r) => r.stato === 200)]);
});

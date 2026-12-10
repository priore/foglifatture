// Flusso utente «Da fare»: dati vuoti e modello completo, con una fattura creata che scala dal riepilogo.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { readdir, readFile, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { creaAmbiente } from './ambiente.js';
import { popolaModello, popolaDaFare } from './datiModello.js';

let amb;
before(async () => { amb = await creaAmbiente({ route: ['config', 'timesheet', 'invoice', 'forfettario', 'sdi'] }); });
after(async () => { await amb?.chiudi(); });

// Impronta di tutti i file della cartella dati: «Da fare» è in sola lettura, il disco non cambia.
async function impronta(cartella) {
  const voci = await readdir(cartella, { withFileTypes: true, recursive: true });
  const righe = [];
  for (const v of voci.filter((x) => x.isFile()).sort((a, b) => path.join(a.parentPath, a.name).localeCompare(path.join(b.parentPath, b.name)))) {
    const p = path.join(v.parentPath, v.name);
    righe.push(`${path.relative(cartella, p)} ${createHash('sha256').update(await readFile(p)).digest('hex')}`);
  }
  return righe.join('\n');
}

const leggi = async () => (await amb.api('GET', '/api/forfettario/da-fare')).corpo;

test('archivio senza dati: «Da fare» è vuoto e non va in errore', async () => {
  const r = await amb.api('GET', '/api/forfettario/da-fare');
  assert.equal(r.stato, 200);
  assert.deepEqual(r.corpo, { gruppi: [], totale: 0 });
});

test('modello completo: struttura coerente, totale = somma delle voci, percorsi verso la fattura', async () => {
  await popolaModello(amb);
  const r = await leggi();
  assert.equal(r.totale, r.gruppi.reduce((s, g) => s + g.voci.length, 0));
  for (const g of r.gruppi) {
    assert.ok(g.titolo && g.azione && g.voci.length, `gruppo ${g.tipo} completo`);
    for (const v of g.voci) assert.match(v.percorso, /^\/(fattura\?|versamenti-f24|impostazioni\?)/);
  }
  assert.equal(JSON.stringify(await leggi()), JSON.stringify(r), 'sola lettura: due chiamate uguali');
  const disco = await impronta(amb.dati);
  await leggi(); await leggi();
  assert.equal(await impronta(amb.dati), disco, 'nessun file scritto o modificato');
});

test('scadenza passata: una fattura inviata e non incassata è tra le scadute (rimuoverla la toglie); una mai inviata no', async () => {
  const gruppoInviare = (await leggi()).gruppi.find((g) => g.tipo === 'fatture-da-inviare');
  assert.ok(gruppoInviare, 'il modello ha fatture da inviare');
  const nonInviata = gruppoInviare.voci[0];
  const urlDi = (v) => `/api/invoice/${v.anno}/${v.mese}/${v.clienteId}/scadenza-pagamento`;
  const scadenzaDi = async (v) => (await amb.api('GET', `/api/invoice/${v.anno}/${v.mese}/${v.clienteId}`)).corpo.dataScadenzaPagamento ?? null;
  const originali = [[nonInviata, await scadenzaDi(nonInviata)]];
  try {
    assert.equal((await amb.api('PATCH', urlDi(nonInviata), { dataScadenzaPagamento: '2020-01-01' })).stato, 200);
    const scaduteDopo = (await leggi()).gruppi.find((g) => g.tipo === 'fatture-scadute');
    assert.ok(!scaduteDopo?.voci.some((x) => x.numero === nonInviata.numero), 'mai inviata: non si chiede di incassarla');
    // Una fattura già inviata e ancora aperta: la prima del modello con invii e senza pagamenti.
    const attivi = new Set((await amb.api('GET', '/api/config')).corpo.clienti.filter((c) => c.attivo !== false).map((c) => c.id));
    const elenco = (await amb.api('GET', '/api/invoice/elenco')).corpo.filter((d) => !d.nota);
    let inviata = null;
    for (const d of elenco) {
      const f = (await amb.api('GET', `/api/invoice/${d.anno}/${d.mese}/${d.clienteId}`)).corpo;
      if (attivi.has(d.clienteId) && !f.pagamenti?.length && !f.importataDaStorico && (f.invii?.some((i) => i.esitoSdi && i.esitoSdi.stato !== 'scartata') || (f.invii?.length && f.invii.at(-1).esito !== 'errore-invio' && f.invii.at(-1).esitoSdi?.stato !== 'scartata'))) { inviata = { ...d, numero: f.numero }; break; }
    }
    assert.ok(inviata, 'il modello ha una fattura inviata e aperta');
    originali.push([inviata, await scadenzaDi(inviata)]);
    assert.equal((await amb.api('PATCH', urlDi(inviata), { dataScadenzaPagamento: '2020-01-01' })).stato, 200);
    const scadute = (await leggi()).gruppi.find((g) => g.tipo === 'fatture-scadute');
    assert.ok(scadute.voci.some((x) => x.numero === inviata.numero && x.scadenza === '2020-01-01'));
    assert.equal((await amb.api('PATCH', urlDi(inviata), { dataScadenzaPagamento: null })).stato, 200);
    const dopo = (await leggi()).gruppi.find((g) => g.tipo === 'fatture-scadute');
    assert.ok(!dopo || !dopo.voci.some((x) => x.numero === inviata.numero));
  } finally {
    for (const [v, data] of originali) await amb.api('PATCH', urlDi(v), { dataScadenzaPagamento: data });
  }
});

test('imprevisti: letture concorrenti uguali, scadenza su fattura inesistente senza effetti', async () => {
  const prima = JSON.stringify(await leggi());
  const disco = await impronta(amb.dati);
  const copie = await Promise.all(Array.from({ length: 5 }, () => leggi()));
  for (const c of copie) assert.equal(JSON.stringify(c), prima);
  const r = await amb.api('PATCH', '/api/invoice/2026/1/inesistente/scadenza-pagamento', { dataScadenzaPagamento: '2020-01-01' });
  assert.ok(r.stato >= 400 && r.stato < 500);
  assert.equal(JSON.stringify(await leggi()), prima);
  assert.equal(await impronta(amb.dati), disco, 'neppure la richiesta su fattura inesistente scrive');
});

test('cliente disattivato: restano scarti e incassi, non le fatture mai inviate; riattivato torna tutto', async () => {
  const prima = await leggi();
  const v = prima.gruppi.find((g) => g.tipo === 'fatture-da-inviare').voci[0];
  const imposta = async (attivo) => {
    const cfg = (await amb.api('GET', '/api/config')).corpo;
    cfg.clienti.find((c) => c.id === v.clienteId).attivo = attivo;
    assert.equal((await amb.api('PUT', '/api/config', cfg)).stato, 200);
  };
  const del = (r, tipo) => (r.gruppi.find((g) => g.tipo === tipo)?.voci ?? []).filter((x) => x.clienteId === v.clienteId);
  const originale = (await amb.api('GET', '/api/config')).corpo;
  try {
    await imposta(false);
    const spento = await leggi();
    assert.deepEqual(del(spento, 'fatture-da-inviare'), []);
    assert.deepEqual(del(spento, 'mesi-da-fatturare'), []);
    for (const tipo of ['fatture-da-risolvere', 'fatture-scadute']) assert.deepEqual(del(spento, tipo), del(prima, tipo), tipo);
  } finally {
    await imposta(true);
  }
  assert.deepEqual(await leggi(), prima);
  assert.deepEqual((await amb.api('GET', '/api/config')).corpo, originale, 'configurazione ripristinata');
});

test('cliente disattivato: nessuna fattura nuova (nessun numero consumato), quelle esistenti si rigenerano', async () => {
  const esistente = (await leggi()).gruppi.find((g) => g.tipo === 'fatture-da-inviare').voci[0];
  const originale = (await amb.api('GET', '/api/config')).corpo;
  const cfg = structuredClone(originale);
  cfg.clienti.find((c) => c.id === esistente.clienteId).attivo = false;
  assert.equal((await amb.api('PUT', '/api/config', cfg)).stato, 200);
  try {
    const disco = await impronta(amb.dati);
    const corpo = { importo: 100, descrizione: 'prova', data: `${esistente.anno + 1}-06-28`, confermaSoglia: true };
    const nuova = await amb.api('POST', `/api/invoice/${esistente.anno + 1}/6/${esistente.clienteId}/genera`, corpo);
    assert.equal(nuova.stato, 409, nuova.testo.slice(0, 200));
    assert.match(nuova.corpo.errore, /disattivato/);
    assert.equal(await impronta(amb.dati), disco, 'nulla scritto');
    const url = `/api/invoice/${esistente.anno}/${esistente.mese}/${esistente.clienteId}`;
    const prima = (await amb.api('GET', url)).corpo;
    const rifatta = await amb.api('POST', `${url}/genera`, { importo: prima.imponibile, descrizione: 'prova', data: prima.data, confermaSoglia: true });
    assert.equal(rifatta.stato, 200, rifatta.testo.slice(0, 200));
    assert.equal(rifatta.corpo.numero, prima.numero);
  } finally {
    assert.equal((await amb.api('PUT', '/api/config', originale)).stato, 200);
  }
});

test('casi di «Da fare»: mese senza fattura, non inviata, scartata, senza ricevuta, F24 a 15 giorni, backup fallito', async (t) => {
  const casi = await popolaDaFare(amb);
  const { avviaBackupAutomatico, fermaBackupAutomatico, statoUltimoBackup } = await import('../services/backupService.js');
  t.after(fermaBackupAutomatico);
  // Destinazione che è un file: il giro del backup automatico fallisce davvero (le notifiche sono spente nel modello).
  const occupata = path.join(amb.radice, 'non-una-cartella');
  await writeFile(occupata, 'x');
  t.mock.timers.enable({ apis: ['setInterval'] });
  avviaBackupAutomatico(async () => ({ backup: { abilitato: true, percorsoDestinazione: occupata, password: 'prova' } }), 1);
  t.mock.timers.tick(60_000);
  for (let i = 0; i < 500 && !statoUltimoBackup(); i++) await new Promise((ok) => setTimeout(ok, 20));

  const { gruppi } = await leggi();
  const gruppo = (tipo) => gruppi.find((g) => g.tipo === tipo);
  const ha = (tipo, caso) => gruppo(tipo)?.voci.some((v) => v.anno === caso.anno && v.mese === caso.mese && v.clienteId === caso.clienteId);
  assert.ok(ha('mesi-da-fatturare', casi.daFatturare), 'mese con ore senza fattura');
  assert.ok(ha('fatture-da-inviare', casi.daInviare), 'fattura generata non inviata');
  assert.ok(ha('fatture-da-risolvere', casi.scartata), 'fattura scartata');
  assert.ok(ha('fatture-da-risolvere', casi.senzaRicevuta), 'senza ricevuta oltre 48 ore');
  assert.equal(gruppo('fatture-da-risolvere').voci.find((v) => v.clienteId === casi.senzaRicevuta.clienteId).stato, 'senza ricevuta');
  assert.ok(gruppo('f24-in-scadenza')?.voci.some((v) => v.id === casi.f24.id && !v.scaduto), 'F24 a 15 giorni');
  assert.ok(gruppo('backup-fallito')?.voci[0].errore, 'backup fallito con il motivo');
  fermaBackupAutomatico();
  assert.equal((await leggi()).gruppi.some((g) => g.tipo === 'backup-fallito'), false, 'backup spento: l\'errore non resta');
});

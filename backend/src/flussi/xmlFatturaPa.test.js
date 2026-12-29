// Flusso utente: XML con rivalsa INPS → reimport in un archivio vuoto; fattura estera salvata senza i dati esteri.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { writeFile, mkdir, chmod } from 'node:fs/promises';
import path from 'node:path';
import { creaAmbiente } from './ambiente.js';
import { popolaModello, generaFattura, simulaEsitoSdi, CLI, ANNO } from './datiModello.js';

let amb;
before(async () => { amb = await creaAmbiente(); await popolaModello(amb); });
after(async () => { await amb.chiudi(); });

const url = (mese, cli) => `/api/invoice/${ANNO}/${mese}/${cli}`;

test('rivalsa INPS: riepilogo con la cassa e reimport senza doppio conteggio', async () => {
  const fattura = (await amb.api('GET', url(1, CLI.rivalsa))).corpo;
  assert.ok(fattura.rivalsaInps > 0);
  const xml = (await amb.api('GET', `${url(1, CLI.rivalsa)}/xml`)).testo;
  assert.match(xml, new RegExp(`<ImponibileImporto>${fattura.nettoAPagare.toFixed(2)}</ImponibileImporto>`));
  const config = (await amb.api('GET', '/api/config')).corpo;
  await amb.conDatiVuoti(async () => {
    await amb.api('PUT', '/api/config', { fornitore: config.fornitore });
    const fd = new FormData();
    fd.append('file', new Blob([xml], { type: 'application/xml' }), 'IT01234567890_RIV01.xml');
    const r = await amb.api('POST', '/api/import/fattura', fd);
    assert.equal(r.stato, 200, r.testo);
    const nuova = (await amb.api('GET', '/api/config')).corpo.clienti.at(-1);
    const letta = (await amb.api('GET', url(1, nuova.id))).corpo;
    assert.deepEqual(
      [letta.imponibile, letta.rivalsaInps, letta.nettoAPagare],
      [fattura.imponibile, fattura.rivalsaInps, fattura.nettoAPagare],
    );
  });
});

test('XML già emessi: importata con ore 0 e accettata con nome fuori Latin-1 si scaricano, la nuova no', async () => {
  const config = (await amb.api('GET', '/api/config')).corpo;
  const xml = (await amb.api('GET', `${url(1, CLI.rivalsa)}/xml`)).testo.replace(/\s*<Quantita>[^<]*<\/Quantita>/, '');
  await amb.conDatiVuoti(async () => {
    await amb.api('PUT', '/api/config', { fornitore: config.fornitore });
    const fd = new FormData();
    fd.append('file', new Blob([xml], { type: 'application/xml' }), 'IT01234567890_ORE00.xml');
    assert.equal((await amb.api('POST', '/api/import/fattura', fd)).stato, 200);
    const nuovo = (await amb.api('GET', '/api/config')).corpo.clienti.at(-1);
    assert.equal((await amb.api('GET', url(1, nuovo.id))).corpo.oreTotali, 0);
    const r = await amb.api('GET', `${url(1, nuovo.id)}/xml`);
    assert.equal(r.stato, 200, r.testo);
  });

  const clienti = config.clienti.map((c) => (c.id === CLI.rivalsa ? { ...c, denominazione: 'Škoda' } : c));
  assert.equal((await amb.api('PUT', '/api/config', { clienti })).stato, 200);
  await simulaEsitoSdi(amb, ANNO, 1, CLI.rivalsa, 'RC');
  const accettata = await amb.api('GET', `${url(1, CLI.rivalsa)}/xml`);
  assert.equal(accettata.stato, 200, accettata.testo);
  assert.equal((await generaFattura(amb, ANNO, 9, CLI.rivalsa, { importo: 100, descrizione: 'x' })).stato, 200);
  const nuova = await amb.api('GET', `${url(9, CLI.rivalsa)}/xml`);
  assert.equal(nuova.stato, 422, nuova.testo);
  assert.match(nuova.corpo.dettagli.join(), /Denominazione cliente/);
});

test('nota di credito: il download segue l’esito della nota, l’invio controlla tutto', async () => {
  await simulaEsitoSdi(amb, ANNO, 3, CLI.it, 'BBBBB');
  const emessa = await amb.api('POST', `${url(3, CLI.it)}/nota-credito`, { conferma: true });
  assert.equal(emessa.stato, 200, emessa.testo);
  const config = (await amb.api('GET', '/api/config')).corpo;
  const clienti = config.clienti.map((c) => (c.id === CLI.it ? { ...c, denominazione: 'Škoda' } : c));
  assert.equal((await amb.api('PUT', '/api/config', { clienti })).stato, 200);
  // Fattura accettata ma nota non ancora: il download della nota controlla.
  assert.equal((await amb.api('GET', `${url(3, CLI.it)}/nota-credito/xml`)).stato, 422);
  const { readJson, writeJson } = await import('../lib/jsonStore.js');
  const chiave = `invoices/${ANNO}-03-${CLI.it}.json`;
  const fattura = await readJson(chiave);
  fattura.notaCredito.invii.push({ progressivoInvio: 'CCCCC', dataInvio: new Date().toISOString(), esito: 'inviata', errore: null, esitoSdi: 'RC' });
  await writeJson(chiave, fattura);
  await writeFile(path.join(config.sdi.percorsoArchivio, `IT${config.fornitore.partitaIva}_CCCCC_RC_001.xml`), '<RicevutaConsegna/>');
  const scaricata = await amb.api('GET', `${url(3, CLI.it)}/nota-credito/xml`);
  assert.equal(scaricata.stato, 200, scaricata.testo);
  assert.equal((await amb.api('POST', `${url(3, CLI.it)}/nota-credito/invia-pec`)).stato, 422);
});

test('download con archivio SDI non configurato o illeggibile: fattura e nota si scaricano', async () => {
  const { readJson, writeJson } = await import('../lib/jsonStore.js');
  const originale = await readJson('config.json');
  const nonCartella = path.join(amb.radice, 'non-cartella');
  const chiusa = path.join(amb.radice, 'chiusa');
  await writeFile(nonCartella, 'x');
  await mkdir(chiusa, { mode: 0o000 });
  // Mese 3: invio senza esito registrato sulla fattura, quindi l'esito si cercherebbe nell'archivio; con nota di credito.
  const clienti = originale.clienti.map((c) => (c.id === CLI.it ? { ...c, denominazione: 'Cliente Italia', paese: 'IT' } : c));
  try {
    for (const sdi of [undefined, null, {}, { percorsoArchivio: '' }, { percorsoArchivio: nonCartella }, { percorsoArchivio: chiusa }]) {
      await writeJson('config.json', { ...originale, clienti, sdi });
      for (const suff of ['/xml', '/nota-credito/xml']) {
        const r = await amb.api('GET', `${url(3, CLI.it)}${suff}`);
        assert.equal(r.stato, 200, `${JSON.stringify(sdi)} ${suff}: ${r.testo}`);
      }
    }
  } finally {
    await chmod(chiusa, 0o700);
    await writeJson('config.json', originale);
  }
});

test('cliente estero, fattura salvata senza i dati esteri: XML bloccato con il motivo', async () => {
  // Come le fatture salvate da versioni precedenti: cliente diventato estero dopo la generazione.
  const config = (await amb.api('GET', '/api/config')).corpo;
  const clienti = config.clienti.map((c) => (c.id === CLI.it ? { ...c, paese: 'DE' } : c));
  assert.equal((await amb.api('PUT', '/api/config', { clienti })).stato, 200);
  const r = await amb.api('GET', `${url(2, CLI.it)}/xml`);
  assert.equal(r.stato, 422, r.testo);
  assert.ok(r.corpo.dettagli.includes('Fattura generata senza i dati per clienti esteri: rigenerala'), r.testo);
});

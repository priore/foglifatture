import { test } from 'node:test';
import assert from 'node:assert/strict';
import keytar from 'keytar';
import { validaConfigCripto, saveConfig, getConfig } from './configService.js';
import { consensoAiValido, VERSIONE_CONSENSO_AI } from '../lib/informativaAi.js';

test('config cripto: valori validi e assenti accettati', () => {
  validaConfigCripto({});
  validaConfigCripto({ metodoPlusvalenze: 'lifo', importBtc: { confermeMinime: 3, intervalloMinuti: 30, urlPrimario: 'https://mempool.space/api' } });
});

test('config cripto: valori non validi rifiutati', () => {
  assert.throws(() => validaConfigCripto({ metodoPlusvalenze: 'fifo' }), /lifo/);
  assert.throws(() => validaConfigCripto({ importBtc: { confermeMinime: 0 } }), /Conferme/);
  assert.throws(() => validaConfigCripto({ importBtc: { intervalloMinuti: 1.5 } }), /Intervallo/);
  assert.throws(() => validaConfigCripto({ importBtc: { urlFallback: 'ftp://x' } }), /URL/);
  assert.throws(() => validaConfigCripto({ importBtc: { urlPrimario: 'non-url' } }), /URL/);
});

// --- percorso dati: sposta, riavvio simulato, lettura dalla nuova cartella ---
import { mkdtemp, rm, writeFile, readFile, mkdir } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { setDataDir, readJson } from '../lib/jsonStore.js';
import { spostaPercorsoDati, applicaPercorsoDatiAllAvvio } from './configService.js';

async function ambiente() {
  const base = await mkdtemp(path.join(os.tmpdir(), 'percorsodati-'));
  const predefinita = path.join(base, 'default');
  await mkdir(predefinita);
  process.env.FOGLIFATTURE_PUNTATORE_DATI = path.join(base, 'puntatore.json');
  setDataDir(predefinita); // la "cartella di default" del test
  return { base, predefinita, riavvia: () => setDataDir(predefinita) };
}

test('percorso dati: dopo sposta e riavvio i dati si leggono dalla nuova cartella', async () => {
  const { base, predefinita, riavvia } = await ambiente();
  try {
    await writeFile(path.join(predefinita, 'config.json'), JSON.stringify({ fornitore: { nome: 'Esempio' } }));
    const nuova = path.join(base, 'nuova');
    await spostaPercorsoDati(nuova);

    riavvia();
    await applicaPercorsoDatiAllAvvio();
    assert.equal((await readJson('config.json')).fornitore.nome, 'Esempio');
  } finally {
    setDataDir(null);
    await rm(base, { recursive: true, force: true });
  }
});

test('percorso dati: migrazione da config.json legacy nella cartella di default', async () => {
  const { base, predefinita } = await ambiente();
  try {
    const vera = path.join(base, 'vera');
    await mkdir(vera);
    await writeFile(path.join(vera, 'config.json'), JSON.stringify({ fornitore: { nome: 'Esempio' } }));
    await writeFile(path.join(predefinita, 'config.json'), JSON.stringify({ dati: { percorso: vera } }));

    await applicaPercorsoDatiAllAvvio();
    assert.equal((await readJson('config.json')).fornitore.nome, 'Esempio');
    assert.equal(JSON.parse(await readFile(process.env.FOGLIFATTURE_PUNTATORE_DATI, 'utf-8')).percorso, vera);
  } finally {
    setDataDir(null);
    await rm(base, { recursive: true, force: true });
  }
});

test('percorso dati: cartella puntata assente blocca l\'avvio, senza puntatore resta il default', async () => {
  const { base, predefinita } = await ambiente();
  try {
    await applicaPercorsoDatiAllAvvio(); // nessun puntatore, nessun legacy: no-op
    await writeFile(process.env.FOGLIFATTURE_PUNTATORE_DATI, JSON.stringify({ percorso: path.join(base, 'scollegata') }));
    await assert.rejects(applicaPercorsoDatiAllAvvio(), /Cartella dati non trovata/);
    assert.equal(await readJson('config.json', null), null);
    assert.ok(predefinita);
  } finally {
    setDataDir(null);
    await rm(base, { recursive: true, force: true });
  }
});

test('percorso dati: una cartella dati già esistente viene collegata senza spostare nulla', async () => {
  const { base, predefinita, riavvia } = await ambiente();
  try {
    const esistente = path.join(base, 'esistente');
    await mkdir(esistente);
    await writeFile(path.join(esistente, 'config.json'), JSON.stringify({ fornitore: { nome: 'Esempio' } }));
    await writeFile(path.join(predefinita, 'altro.json'), '{}');
    await spostaPercorsoDati(esistente);

    assert.equal((await readJson('config.json')).fornitore.nome, 'Esempio');
    assert.equal((await readFile(path.join(predefinita, 'altro.json'), 'utf-8')), '{}');
    riavvia();
    await applicaPercorsoDatiAllAvvio();
    assert.equal((await readJson('config.json')).fornitore.nome, 'Esempio');
  } finally {
    setDataDir(null);
    await rm(base, { recursive: true, force: true });
  }
});

test('salvataggio: il percorso archivio SDI scelto altrove non viene sostituito dal predefinito embedded', async () => {
  const { base, predefinita } = await ambiente();
  globalThis.__percorsoSdiPredefinito = 'ricevute-sdi';
  try {
    const esterno = path.join(base, 'fuori', 'SDI');
    await writeFile(path.join(predefinita, 'config.json'), JSON.stringify({ sdi: { percorsoArchivio: esterno } }));
    const { saveConfig, getConfig } = await import('./configService.js');
    const letta = await getConfig();
    await saveConfig({ sdi: { percorsoArchivio: letta.sdi.percorsoArchivio } });
    assert.equal((await readJson('config.json')).sdi.percorsoArchivio, esterno);
    await saveConfig({ sdi: { percorsoArchivio: path.join(base, 'altro') } });
    assert.equal((await readJson('config.json')).sdi.percorsoArchivio, path.join(base, 'altro'));
  } finally {
    delete globalThis.__percorsoSdiPredefinito;
    setDataDir(null);
    await rm(base, { recursive: true, force: true });
  }
});

// --- consenso AI: la versione si registra solo sul gesto di consenso ---

test('consenso AI: cambia solo col suo gesto; il salvataggio completo non lo convalida né lo annulla', async () => {
  keytar.getPassword = async () => null;
  keytar.setPassword = async () => {};
  keytar.deletePassword = async () => true;
  const dir = await mkdtemp(path.join(os.tmpdir(), 'consenso-'));
  setDataDir(dir);
  try {
    // Come una versione precedente: il flag c'è, la versione del testo no.
    await writeFile(path.join(dir, 'config.json'), JSON.stringify({ ai: { autorizzaDatiFiscali: true } }));
    assert.equal(consensoAiValido(await getConfig()), false);
    const copiaVecchia = await getConfig();
    await saveConfig(copiaVecchia); // «Salva» delle impostazioni: flag riportato com'era
    assert.equal(consensoAiValido(await getConfig()), false);
    await saveConfig({ ai: { autorizzaDatiFiscali: true } });
    assert.equal(consensoAiValido(await getConfig()), true);
    assert.equal((await getConfig()).ai.versioneConsenso, VERSIONE_CONSENSO_AI); // gesto col solo flag: la versione c'è
    await saveConfig({ ...copiaVecchia, ai: { autorizzaDatiFiscali: false } }); // copia letta prima del consenso
    assert.equal(consensoAiValido(await getConfig()), true);
    await saveConfig({ ai: { autorizzaDatiFiscali: false } });
    assert.equal((await getConfig()).ai.versioneConsenso, '');
  } finally {
    setDataDir(null);
    await rm(dir, { recursive: true, force: true });
  }
});

test('consenso AI: un patch misto o con la versione del chiamante salva il resto, non il consenso', async () => {
  keytar.getPassword = async () => null;
  keytar.setPassword = async () => {};
  keytar.deletePassword = async () => true;
  const dir = await mkdtemp(path.join(os.tmpdir(), 'consenso-misto-'));
  setDataDir(dir);
  try {
    const misti = [
      [{ ai: { autorizzaDatiFiscali: true }, reminder: { abilitato: true } }, true],
      [{ ai: { autorizzaDatiFiscali: true, versioneConsenso: VERSIONE_CONSENSO_AI }, reminder: { abilitato: false } }, false],
      [{ ai: { versioneConsenso: VERSIONE_CONSENSO_AI }, reminder: { abilitato: true } }, true],
    ];
    for (const [patch, promemoria] of misti) {
      await saveConfig(patch);
      const { ai, reminder } = await getConfig();
      assert.deepEqual([ai.autorizzaDatiFiscali, ai.versioneConsenso], [false, '']);
      assert.equal(reminder.abilitato, promemoria);
    }
    // E un consenso già dato resta: né spento né riscritto.
    await saveConfig({ ai: { autorizzaDatiFiscali: true } });
    await saveConfig({ ai: { autorizzaDatiFiscali: false, versioneConsenso: 'altra' }, reminder: { abilitato: false } });
    const { ai, reminder } = await getConfig();
    assert.deepEqual([ai.autorizzaDatiFiscali, ai.versioneConsenso], [true, VERSIONE_CONSENSO_AI]);
    assert.equal(reminder.abilitato, false);
  } finally {
    setDataDir(null);
    await rm(dir, { recursive: true, force: true });
  }
});

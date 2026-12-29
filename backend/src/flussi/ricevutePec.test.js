// Flusso utente: controllo della casella PEC con un server IMAP finto. Fatture d'acquisto lasciate non lette,
// segnalate una volta sola e non riscaricate; ricevute SDI archiviate anche in mail miste; EC con rifiuto.
import { test, mock, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, rm, readdir } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';

const casella = new Map(); // uid -> { id, grezzo, letta }
let scaricati = [];
mock.module('imapflow', {
  exports: {
    ImapFlow: class {
      async connect() {}
      async getMailboxLock() { return { release() {} }; }
      async search(q) { return [...casella].filter(([, m]) => q.since || !m.letta).map(([uid]) => uid); }
      async *fetch(uid) { const m = casella.get(Number(uid)); yield { envelope: { messageId: 'idIntestazione' in m ? m.idIntestazione : m.id } }; }
      async download(uid) { scaricati.push(uid); return { content: Buffer.from(casella.get(uid).grezzo) }; }
      async messageFlagsAdd(uid) { casella.get(uid).letta = true; }
      async logout() {}
    },
  },
});
// mailparser vero, tranne per un allegato EML marcato come illeggibile.
const { simpleParser: parserVero } = await import('mailparser');
mock.module('mailparser', {
  exports: { simpleParser: async (s) => { if (String(s).startsWith('EML-ROTTO')) throw new Error('EML illeggibile'); return parserVero(s); } },
});
// AI e portachiavi finti: nessuna chiamata esterna, si contano le richieste all'AI.
const richiesteAi = [];
mock.module('../services/aiRouterService.js', {
  exports: { chiamaAI: async (prompt) => { richiesteAi.push(prompt); return { testo: 'richiede attenzione' }; } },
});
mock.module('keytar', { exports: { default: { getPassword: async () => null, setPassword: async () => {} } } });
const notifiche = [];
mock.module('../lib/notifier.js', {
  exports: { notifica: (titolo, testo) => notifiche.push({ titolo, testo }), notificaConDedup: async () => {}, cancellaDedup: async () => {} },
});

const { controllaRicevuteSdi, statoSdiFattura, listaRicevutePerFattura } = await import('../services/sdiRicevuteService.js');
const { setDataDir, readJson, writeJson } = await import('../lib/jsonStore.js');

const PEC = { imapHost: 'imap.example.com', casellaMittente: 'a@example.com', passwordMittente: 'x' };
let radice;
let archivio;
before(async () => {
  radice = await mkdtemp(path.join(os.tmpdir(), 'pec-'));
  archivio = path.join(radice, 'archivio');
  setDataDir(radice);
});
after(async () => { await rm(radice, { recursive: true, force: true }); });

const mail = (uid, allegati) => {
  const parti = allegati.map(([nome, testo, tipo = 'application/xml']) =>
    `--x\r\nContent-Type: ${tipo}; name="${nome}"\r\nContent-Disposition: attachment; filename="${nome}"\r\nContent-Transfer-Encoding: base64\r\n\r\n${Buffer.from(testo).toString('base64')}\r\n`).join('');
  const id = `<m${uid}@pec.example.com>`;
  casella.set(uid, {
    id, letta: false,
    grezzo: `From: sdi@pec.fatturapa.it\r\nSubject: Invio ${uid}\r\nMessage-ID: ${id}\r\nContent-Type: multipart/mixed; boundary="x"\r\n\r\n${parti}--x--\r\n`,
  });
};
const fatturaAcquisto = ['IT09999999999_AAAAA.xml', '<p:FatturaElettronica versione="FPR12"/>'];
const ricevuta = (nome, radiceXml, extra = '') => [nome, `<ns2:${radiceXml}>${extra}</ns2:${radiceXml}>`];
const controlla = (opzioni) => controllaRicevuteSdi(PEC, archivio, null, opzioni);
const acquisti = () => notifiche.filter((n) => n.titolo.includes('acquisto'));

test('fattura d\'acquisto e mail mista: restano non lette, una notifica ciascuna, ricevuta archiviata; ricevuta sola segnata letta', async () => {
  mail(1, [fatturaAcquisto]);
  mail(2, [fatturaAcquisto, ricevuta('IT01234567890_00001_RC_001.xml', 'RicevutaConsegna')]);
  mail(3, [ricevuta('IT01234567890_00002_RC_001.xml', 'RicevutaConsegna')]);
  assert.deepEqual(await controlla(), { nuove: 2 });
  assert.deepEqual([1, 2, 3].map((u) => casella.get(u).letta), [false, false, true]);
  assert.equal(acquisti().length, 2);
  assert.match(acquisti()[0].testo, /non archivia/);
  assert.equal((await listaRicevutePerFattura(archivio, 'IT01234567890_00001')).length, 1);
});

test('secondo giro: nessuno scaricamento né nuova notifica', async () => {
  scaricati = [];
  await controlla();
  assert.deepEqual(scaricati, []);
  assert.equal(acquisti().length, 2);
});

test('recupero arretrati: le mail si riscaricano, così una ricevuta mancante qui torna in archivio', async () => {
  await rm(archivio, { recursive: true, force: true });
  scaricati = [];
  await controlla({ dal: new Date('2026-01-01') });
  assert.deepEqual(scaricati, [1, 2, 3]);
  assert.equal((await listaRicevutePerFattura(archivio, 'IT01234567890_00001')).length, 1);
  assert.equal(acquisti().length, 2);
});

test('ricevuta non archiviata: Message-ID non registrato e mail non segnata letta', async () => {
  casella.clear();
  // La scrittura della ricevuta fallisce: l'archivio è un file, non una cartella.
  const { writeFile } = await import('node:fs/promises');
  const bloccato = path.join(radice, 'file');
  await writeFile(bloccato, 'x');
  mail(4, [fatturaAcquisto, ricevuta('IT01234567890_00003_RC_001.xml', 'RicevutaConsegna')]);
  const esito = await controllaRicevuteSdi(PEC, bloccato, null);
  assert.ok(esito.errore);
  assert.equal(casella.get(4).letta, false);
  assert.equal((await readJson('fattureRicevutePec.json', {}))['<m4@pec.example.com>'], undefined);
  scaricati = [];
  await controlla();
  assert.deepEqual(scaricati, [4]);
  assert.ok((await readJson('fattureRicevutePec.json', {}))['<m4@pec.example.com>']);
});

test('EC con rifiuto (EC02) va tra le rifiutate e non vale come accettazione', async () => {
  casella.clear();
  mail(5, [ricevuta('IT01234567890_00004_EC_001.xml', 'NotificaEsitoCommittente', '<Esito>EC02</Esito>')]);
  mail(6, [ricevuta('IT01234567890_00005_EC_001.xml', 'NotificaEsitoCommittente', '<Esito>EC01</Esito>')]);
  await controlla();
  const file = await readdir(archivio, { recursive: true });
  assert.ok(file.some((f) => f.includes(path.join('Rifiutate', 'IT01234567890_00004'))));
  assert.ok(file.some((f) => f.includes(path.join('Accettate', 'IT01234567890_00005'))));
  const config = { fornitore: { partitaIva: '01234567890' }, sdi: { percorsoArchivio: archivio } };
  const stato = async (progressivoInvio) => (await statoSdiFattura({ invii: [{ progressivoInvio, dataInvio: '2026-01-01T00:00:00Z' }] }, config)).stato;
  assert.equal(await stato('00004'), 'in-attesa');
  assert.equal(await stato('00005'), 'accettata');
});

test('scarto, reinvio in attesa, nuovo scarto: il promemoria tace finché non arriva la nuova ricevuta', async () => {
  const { saveInvoice } = await import('../services/invoiceService.js');
  const { controllaPromemoriaScartoSdi } = await import('../services/sdiScartoReminderService.js');
  const config = { fornitore: { partitaIva: '01234567890' }, sdi: { percorsoArchivio: archivio } };
  const invio = (progressivoInvio) => ({ progressivoInvio, dataInvio: new Date().toISOString(), esito: 'inviata' });
  const salva = (invii) => saveInvoice(2026, 12, 'cli1', { numero: '12', clienteId: 'cli1', anno: 2026, mese: 12, invii });
  const promemoria = async () => {
    notifiche.length = 0;
    await controllaPromemoriaScartoSdi(async () => config);
    return notifiche.filter((n) => n.titolo === 'Fattura scartata da SDI').length;
  };

  mail(10, [ricevuta('IT01234567890_00010_NS_001.xml', 'NotificaScarto')]);
  await controlla();
  await salva([invio('00010'), invio('00011')]);
  assert.equal((await statoSdiFattura({ invii: [invio('00010'), invio('00011')] }, config)).stato, 'in-attesa');
  assert.equal(await promemoria(), 0);

  mail(11, [ricevuta('IT01234567890_00011_NS_001.xml', 'NotificaScarto')]);
  await controlla();
  assert.equal(await promemoria(), 1);
});

test('fattura d\'acquisto .xml e .xml.p7m: non lette, una notifica, non archiviate; ogni tipo di ricevuta non è scambiato per fattura', async () => {
  casella.clear();
  notifiche.length = 0;
  await rm(archivio, { recursive: true, force: true });
  mail(10, [['IT09999999999_00001.xml', '<p:FatturaElettronica versione="FPR12"/>']]);
  mail(11, [['IT09999999999_00002.xml.p7m', 'firma CAdES', 'application/pkcs7-mime']]);
  const tipi = { RC: 'RicevutaConsegna', NS: 'RicevutaScarto', MC: 'NotificaMancataConsegna', NE: 'NotificaEsito', MT: 'FileMetadati', EC: 'NotificaEsitoCommittente', SE: 'ScartoEsitoCommittente', DT: 'NotificaDecorrenzaTermini', AT: 'AttestazioneTrasmissioneFattura' };
  const uid = Object.entries(tipi).map(([tipo, radiceXml], i) => {
    mail(20 + i, [ricevuta(`IT01234567890_00009_${tipo}_001.xml`, radiceXml)]);
    return 20 + i;
  });
  await controlla();
  assert.deepEqual([10, 11].map((u) => casella.get(u).letta), [false, false]);
  assert.deepEqual(uid.filter((u) => !casella.get(u).letta), []);
  assert.equal(acquisti().length, 2);
  const file = (await readdir(archivio, { recursive: true })).filter((f) => f.endsWith('.xml') || f.endsWith('.p7m'));
  assert.ok(file.every((f) => !f.includes('IT09999999999')), 'fatture d\'acquisto non archiviate');
  assert.deepEqual(file.map((f) => f.match(/_([A-Z]{2})_001/)[1]).sort(), ['AT', 'DT', 'EC', 'MC', 'NE', 'NS', 'RC']);
});

test('doppioni: intestazione senza Message-ID, mail senza Message-ID e chiave registrata da prima', async () => {
  casella.clear();
  notifiche.length = 0;
  mail(30, [fatturaAcquisto]);
  casella.get(30).idIntestazione = null;
  mail(31, [fatturaAcquisto]);
  Object.assign(casella.get(31), { idIntestazione: null, grezzo: casella.get(31).grezzo.replace(/Message-ID: .*\r\n/, '') });
  await controlla();
  assert.equal(acquisti().length, 2);
  scaricati = [];
  await controlla();
  assert.deepEqual(scaricati, []);
  assert.equal(acquisti().length, 2);
  // Chiave salvata da prima (Message-ID del messaggio), intestazione senza: si scarica una volta, senza notifica.
  mail(32, [fatturaAcquisto]);
  casella.get(32).idIntestazione = null;
  const viste = await readJson('fattureRicevutePec.json', {});
  await writeJson('fattureRicevutePec.json', { ...viste, '<m32@pec.example.com>': {} });
  await controlla();
  await controlla();
  assert.deepEqual(scaricati, [32]);
  assert.equal(acquisti().length, 2);
});

test('EML interno illeggibile: due giri, un solo scaricamento e una sola notifica; la ricevuta valida è archiviata', async () => {
  casella.clear();
  notifiche.length = 0;
  await rm(archivio, { recursive: true, force: true });
  const eml = ['rotto.eml', 'EML-ROTTO', 'message/rfc822'];
  mail(40, [eml, ricevuta('IT01234567890_00040_RC_001.xml', 'RicevutaConsegna')]);
  mail(41, [eml, fatturaAcquisto]);
  scaricati = [];
  await controlla();
  await controlla();
  assert.deepEqual(scaricati, [40, 41]);
  assert.deepEqual([40, 41].map((u) => casella.get(u).letta), [false, false]);
  assert.equal(acquisti().length, 1);
  assert.equal(notifiche.filter((n) => n.titolo === 'Ricevuta SDI').length, 1);
  assert.equal((await listaRicevutePerFattura(archivio, 'IT01234567890_00040')).length, 1);
});

test('vecchia config con sdi.autorizzaAiPec true: si carica e nessun contenuto PEC va all\'AI', async () => {
  casella.clear();
  notifiche.length = 0;
  await rm(archivio, { recursive: true, force: true });
  await writeJson('config.json', { sdi: { autorizzaAiPec: true, percorsoArchivio: archivio } });
  const { getConfig } = await import('../services/configService.js');
  const config = await getConfig();
  assert.equal(config.sdi.autorizzaAiPec, true);
  mail(50, [ricevuta('IT01234567890_00050_NE_001.xml', 'NotificaEsito', '<Esito>EC02</Esito><Descrizione>Manca il numero ordine</Descrizione>')]);
  mail(51, [['sconosciuto.xml', '<Sconosciuto>dato riservato</Sconosciuto>']]);
  mail(52, [['nota.txt', 'testo riservato', 'text/plain']]);
  assert.deepEqual(await controllaRicevuteSdi(PEC, archivio, config), { nuove: 1 });
  assert.deepEqual(richiesteAi, []);
  assert.deepEqual(notifiche.map((n) => n.titolo), ['Ricevuta SDI', 'Ricevute SDI']);
  assert.deepEqual([50, 51, 52].map((u) => casella.get(u).letta), [true, true, true]);
  assert.equal((await listaRicevutePerFattura(archivio, 'IT01234567890_00050')).length, 1);
});

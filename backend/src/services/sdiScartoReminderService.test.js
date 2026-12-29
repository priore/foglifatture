// Promemoria fattura scartata dallo SDI: quando avvisa, quando no, una volta al giorno, 5 giorni per la riemissione.
import { test, beforeEach, after, mock } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, rm, mkdir, writeFile, utimes } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';

const notifiche = [];
const errori = [];
const dettagli = [];
mock.module(new URL('../lib/notifier.js', import.meta.url), { namedExports: { notifica: async (titolo, messaggio) => { notifiche.push({ titolo, messaggio }); }, notificaConDedup: async () => {}, cancellaDedup: async () => {} } });
const muto = { debug() {}, info() {}, warn() {}, error: (m, d) => { errori.push(m); dettagli.push(d); } };
mock.module(new URL('../lib/logger.js', import.meta.url), { namedExports: { logger: muto, pecLogger: muto, sdiLogger: muto } });

const { setDataDir } = await import('../lib/jsonStore.js');
const { saveInvoice, getInvoice } = await import('./invoiceService.js');
const { controllaPromemoriaScartoSdi: controlla, avviaPromemoriaScartoSdi, fermaPromemoriaScartoSdi } = await import('./sdiScartoReminderService.js');

const radice = await mkdtemp(path.join(os.tmpdir(), 'scarto-'));
const archivio = path.join(radice, 'ricevute');
const getConfig = async () => ({ fornitore: { partitaIva: '01234567890' }, sdi: { percorsoArchivio: archivio } });
let n = 0;
beforeEach(async () => {
  notifiche.length = 0; errori.length = 0; dettagli.length = 0;
  setDataDir(path.join(radice, `dati-${++n}`));
  await rm(archivio, { recursive: true, force: true });
  await mkdir(archivio, { recursive: true });
  mock.timers.reset();
  mock.timers.enable({ apis: ['Date'], now: new Date('2027-01-10T09:00:00Z') });
});
after(async () => { mock.timers.reset(); await rm(radice, { recursive: true, force: true }); });

const orologio = (iso) => mock.timers.setTime(new Date(iso).getTime());
const invio = (stato, data = '2027-01-10T09:00:00Z', progressivoInvio = 'AAAAA') => ({ progressivoInvio, dataInvio: data, esito: 'inviata', ...(stato ? { esitoSdi: { stato, data } } : {}) });
const salva = (numero, extra) => saveInvoice(2026, 12, `cli${numero}`, { numero: String(numero), clienteId: `cli${numero}`, anno: 2026, mese: 12, invii: [], ...extra });
const messaggi = () => notifiche.map((x) => x.messaggio);

test('scartata oggi: avvisa con 5 giorni residui e segna il giorno senza toccare il resto', async () => {
  await salva(7, { imponibile: 100, invii: [invio('scartata')] });
  await controlla(getConfig);
  assert.deepEqual(notifiche, [{ titolo: 'Fattura scartata da SDI', messaggio: 'Fattura n.7 scartata da SDI: 5 giorni residui per correggere e reinviare.' }]);
  const f = await getInvoice(2026, 12, 'cli7');
  assert.equal(f.ultimaNotificaScartoSdi, '2027-01-10');
  assert.equal(f.imponibile, 100);
  assert.equal(f.invii.length, 1);
});

test('nessun doppione nello stesso giorno; il giorno dopo un nuovo avviso', async () => {
  await salva(7, { invii: [invio('scartata')] });
  await controlla(getConfig);
  orologio('2027-01-10T22:00:00Z'); // 23:00 a Roma: stesso giorno
  await controlla(getConfig);
  await controlla(getConfig);
  assert.equal(notifiche.length, 1);
  orologio('2027-01-11T09:00:00Z');
  await controlla(getConfig);
  assert.equal(notifiche.length, 2);
  assert.match(messaggi()[1], /4 giorni residui/);
});

test('termine: al quinto giorno scade oggi, dal sesto superato', async () => {
  await salva(7, { invii: [invio('scartata')] });
  orologio('2027-01-15T09:00:00Z');
  await controlla(getConfig);
  orologio('2027-01-16T09:00:00Z');
  await controlla(getConfig);
  assert.match(messaggi()[0], /scade oggi/);
  assert.match(messaggi()[1], /scartata da 6 giorni: termine di 5 giorni per la riemissione SUPERATO/);
});

test('nessun avviso: mai inviata, in attesa, accettata, importata, reinvio accettato, duplicato scartato dopo l\'accettazione', async () => {
  await salva(1, {});
  await salva(2, { invii: [invio(null)] });
  await salva(3, { invii: [invio('accettata')] });
  await salva(4, { importataDaStorico: true, invii: [invio('scartata')] });
  await salva(5, { invii: [invio('scartata'), invio('accettata', undefined, 'BBBBB')] });
  await salva(6, { invii: [invio('accettata'), invio('scartata', undefined, 'CCCCC')] });
  await controlla(getConfig);
  assert.deepEqual(messaggi(), []);
  assert.equal((await getInvoice(2026, 12, 'cli1')).ultimaNotificaScartoSdi, undefined);
});

test('scarto noto solo dalla ricevuta nell\'archivio: avvisa', async () => {
  await salva(8, { invii: [invio(null, undefined, 'DDDDD')] });
  await writeFile(path.join(archivio, 'IT01234567890_DDDDD_NS_001.xml'), '<ListaErrori><Errore><Codice>00300</Codice><Descrizione>x</Descrizione></Errore></ListaErrori>');
  await controlla(getConfig);
  assert.equal(notifiche.length, 1);
  assert.match(messaggi()[0], /^Fattura n\.8 scartata/);
});

const ricevutaFile = async (progressivo, tipo, iso) => {
  const file = path.join(archivio, `IT01234567890_${progressivo}_${tipo}_001.xml`);
  await writeFile(file, '<x/>');
  await utimes(file, new Date(iso), new Date(iso));
};
const fallito = (progressivo) => ({ ...invio(null, undefined, progressivo), esito: 'errore-invio' });

test('reinvio in attesa di ricevuta: nessun avviso per lo scarto precedente, registrato o solo in archivio', async () => {
  await salva(1, { invii: [invio('scartata'), invio(null, undefined, 'BBBBB')] });
  await salva(2, { invii: [invio(null, undefined, 'CCCCC'), invio(null, undefined, 'DDDDD')] });
  await ricevutaFile('CCCCC', 'NS', '2027-01-10T09:00:00Z');
  await controlla(getConfig);
  assert.deepEqual(messaggi(), []);
});

test('reinvio non partito (errore-invio): lo scarto resta aperto e il promemoria continua', async () => {
  await salva(1, { invii: [invio('scartata'), fallito('BBBBB')] });
  await salva(2, { invii: [invio(null, undefined, 'CCCCC'), fallito('DDDDD')] });
  await ricevutaFile('CCCCC', 'NS', '2027-01-10T09:00:00Z');
  await controlla(getConfig);
  assert.equal(notifiche.length, 2);
});

test('reinvio scartato di nuovo: il termine decorre dal nuovo scarto', async () => {
  await salva(1, { invii: [invio(null, undefined, 'AAAAA'), invio(null, undefined, 'BBBBB')] });
  await ricevutaFile('AAAAA', 'NS', '2027-01-02T09:00:00Z');
  await ricevutaFile('BBBBB', 'NS', '2027-01-09T09:00:00Z');
  await controlla(getConfig);
  assert.match(messaggi()[0], /: 4 giorni residui/);
});

test('accettazione di un invio precedente dopo lo scarto del reinvio: nessun avviso', async () => {
  await salva(1, { invii: [invio(null, undefined, 'AAAAA'), invio('scartata', undefined, 'BBBBB')] });
  await ricevutaFile('AAAAA', 'RC', '2027-01-10T10:00:00Z');
  await controlla(getConfig);
  assert.deepEqual(messaggi(), []);
});

test('ricevuta alle 23:30 di Roma: il giorno dopo restano 4 giorni, e la chiave del giorno è quella di Roma', async () => {
  await salva(1, { invii: [invio('scartata', '2027-01-10T22:30:00Z')] });
  orologio('2027-01-10T23:30:00Z'); // 00:30 dell'11 a Roma
  await controlla(getConfig);
  assert.match(messaggi()[0], /: 4 giorni residui/);
  assert.equal((await getInvoice(2026, 12, 'cli1')).ultimaNotificaScartoSdi, '2027-01-11');
});

test('cambio dell\'ora legale e solare: si contano i giorni di calendario', async () => {
  await salva(1, { invii: [invio('scartata', '2027-03-27T12:00:00Z')] });
  orologio('2027-03-28T22:30:00Z'); // 29 marzo a Roma
  await controlla(getConfig);
  await salva(2, { invii: [invio('scartata', '2027-10-30T21:30:00Z')] }); // 30 ottobre alle 23:30
  orologio('2027-10-31T23:30:00Z'); // 1 novembre a Roma
  await controlla(getConfig);
  assert.match(messaggi()[0], /n\.1 .*: 3 giorni residui/);
  assert.match(messaggi().find((m) => m.includes('n.2 ')), /: 3 giorni residui/);
});

test('fattura illeggibile in mezzo: le altre ricevono il promemoria, l\'errore indica quale', async () => {
  for (const i of [1, 2, 3]) await salva(i, { invii: [invio('scartata')] });
  // Un invio nullo fa fallire il calcolo dello stato della sola seconda fattura.
  await salva(2, { invii: [null] });
  await controlla(getConfig);
  assert.deepEqual(messaggi().map((m) => m.match(/n\.(\d+)/)[1]), ['1', '3']);
  assert.equal(dettagli.length, 1);
  assert.deepEqual([dettagli[0].anno, dettagli[0].mese, dettagli[0].clienteId], [2026, 12, 'cli2']);
});

test('più fatture scartate: un avviso per ciascuna', async () => {
  await salva(1, { invii: [invio('scartata')] });
  await salva(2, { invii: [invio('scartata', '2027-01-08T09:00:00Z')] });
  await controlla(getConfig);
  assert.deepEqual(messaggi().map((m) => m.match(/n\.(\d+).*?(\d+) giorni residui/).slice(1)), [['1', '5'], ['2', '3']]);
});

test('errore nella lettura della configurazione SDI: registrato nel log, il giro non lancia', async () => {
  await salva(1, { invii: [invio(null)] });
  await controlla(async () => ({}));
  assert.deepEqual(errori, ['Errore promemoria scarto SDI']);
});

test('timer: un giro ogni ora, un solo timer anche se avviato due volte, fermabile', () => {
  mock.timers.reset();
  mock.timers.enable({ apis: ['setInterval'] });
  let giri = 0;
  const conta = async () => { giri++; return getConfig(); };
  avviaPromemoriaScartoSdi(conta);
  avviaPromemoriaScartoSdi(conta);
  mock.timers.tick(59 * 60 * 1000);
  assert.equal(giri, 0);
  mock.timers.tick(60 * 1000);
  assert.equal(giri, 1);
  fermaPromemoriaScartoSdi();
  mock.timers.tick(3 * 60 * 60 * 1000);
  assert.equal(giri, 1);
});

test('scarto senza data o con data illeggibile: avvisa senza contare i giorni', async () => {
  await salva(7, { invii: [{ ...invio('scartata'), esitoSdi: { stato: 'scartata', data: null } }] });
  await salva(8, { invii: [{ ...invio('scartata'), esitoSdi: { stato: 'scartata', data: 'non-una-data' } }] });
  await controlla(getConfig);
  assert.deepEqual(messaggi().sort(), [7, 8].map((num) => `Fattura n.${num} scartata da SDI: correggi e reinvia entro 5 giorni dalla notifica di scarto.`));
  assert.equal(errori.length, 0);
});

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { leggiZip } from './zipReader.js';
import { creaZip } from './zipDiProva.js';

test('legge file compressi e non compressi, salta cartelle', () => {
  const zip = creaZip([
    { nome: 'cartella/', contenuto: Buffer.alloc(0), metodo: 0 },
    { nome: 'a.xml', contenuto: Buffer.from('<a/>'.repeat(50)) },
    { nome: 'b.xml', contenuto: Buffer.from('<b/>'), metodo: 0 },
  ]);
  const file = leggiZip(zip);
  assert.deepEqual(file.map(f => f.nome), ['a.xml', 'b.xml']);
  assert.equal(file[0].contenuto.toString(), '<a/>'.repeat(50));
  assert.equal(file[1].contenuto.toString(), '<b/>');
});

test('rifiuta file oltre il limite e troppi file', () => {
  const zip = creaZip([{ nome: 'grande.xml', contenuto: Buffer.alloc(1000, 'x') }]);
  assert.throws(() => leggiZip(zip, { maxFile: 100, maxNumeroFile: 10, maxTotale: 1e6 }), /troppo grande/);
  const due = creaZip([{ nome: 'a', contenuto: Buffer.from('1') }, { nome: 'b', contenuto: Buffer.from('2') }]);
  assert.throws(() => leggiZip(due, { maxFile: 100, maxNumeroFile: 1, maxTotale: 1e6 }), /troppi file/);
});

test('rifiuta dimensione dichiarata falsa (zip bomb)', () => {
  const zip = creaZip([{ nome: 'bomba.xml', contenuto: Buffer.alloc(10000, 'x') }]);
  // dimensione non compressa dichiarata: 10 byte, reale 10000
  const i = zip.indexOf(Buffer.from([0x50, 0x4b, 0x01, 0x02]));
  zip.writeUInt32LE(10, i + 24);
  assert.throws(() => leggiZip(zip, { maxFile: 100, maxNumeroFile: 10, maxTotale: 1e6 }), /decomprimibile|troppo grande/);
});

test('non-ZIP ⇒ errore', () => {
  assert.throws(() => leggiZip(Buffer.from('non uno zip, solo testo lungo abbastanza per il controllo')), /non valido/);
});

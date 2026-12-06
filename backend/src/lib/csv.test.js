import { test } from 'node:test';
import assert from 'node:assert/strict';
import { parseCsv } from './csv.js';

test('campi tra virgolette: separatore, virgolette doppie, a capo e spazi dopo la chiusura', () => {
  assert.deepEqual(parseCsv('a;b;c\n"x;y";"he said ""hi""" ;"due\nrighe"'), [['a', 'b', 'c'], ['x;y', 'he said "hi"', 'due\nrighe']]);
});

test('virgolette aperte e mai chiuse: restano testo e le righe successive non si perdono', () => {
  assert.deepEqual(parseCsv('a;b\n1;"Bonifico Rossi\n2;due\n3;tre'), [['a', 'b'], ['1', '"Bonifico Rossi'], ['2', 'due'], ['3', 'tre']]);
});

test('virgoletta spaiata seguita da un campo tra virgolette: nessuna riga inghiottita', () => {
  assert.deepEqual(parseCsv('a;b\n1;"Rossi\n2;due\n3;"tre; bis"\n4;"x\n5;y'),
    [['a', 'b'], ['1', '"Rossi'], ['2', 'due'], ['3', 'tre; bis'], ['4', '"x'], ['5', 'y']]);
});

test('molte virgolette spaiate: il risultato mantiene tutte le righe', () => {
  const righe = Array.from({ length: 300 }, (_, i) => `${i};"nota ${i}`);
  assert.equal(parseCsv(['a;b', ...righe].join('\n')).length, 301);
});

test('un record per riga: una virgoletta in fondo a una riga successiva non chiude quella aperta prima', () => {
  const csv = 'a;b\r\n1;"Rossi\r\n2;monitor 27"\r\n3;"""\r\n4;"""\r\n5;"ok; così"';
  assert.deepEqual(parseCsv(csv, { multiriga: false }).map((r) => r[0]), ['a', '1', '2', '3', '4', '5']);
  assert.equal(parseCsv(csv, { multiriga: false }).at(-1)[1], 'ok; così');
});

test('campo lungo pieno di virgolette: tempo lineare', () => {
  const inizio = performance.now();
  assert.equal(parseCsv(`a,b\nx${'"'.repeat(400_000)},1`).length, 2);
  assert.ok(performance.now() - inizio < 2000, 'tempo quadratico');
});

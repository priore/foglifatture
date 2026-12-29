import { test } from 'node:test';
import assert from 'node:assert/strict';
import { testoXml, spezzaCausale } from './testoXml.js';

test('testoXml sostituisce i caratteri tipografici e lascia intatto il Latin-1', () => {
  assert.equal(testoXml('l\u2019app \u201cX\u201d \u2013 \u2014 \u2212 \u2026 5 \u20ac\r\na\u2003b\u2028c'), 'l\'app "X" - - - ... 5 EUR\r\na b c');
  const latin1 = 'Città 12° «ok» §\u00a0\t\u00ff';
  assert.equal(testoXml(latin1), latin1);
  assert.equal(testoXml('a\nb\r\nc\td\u0085e'), 'a\nb\r\nc\td\u0085e');
  assert.equal(testoXml('e\u0301'), 'é');
  assert.equal(testoXml('Škoda'), 'Škoda');
  assert.equal(testoXml(undefined), '');
});

test('spezzaCausale: parole intere, al massimo 200 caratteri, nulla perso', () => {
  const testo = 'parola '.repeat(70).trim();
  const parti = spezzaCausale(testo);
  assert.ok(parti.length > 1 && parti.every((p) => p.length <= 200));
  assert.equal(parti.join(' '), testo);
  assert.deepEqual(spezzaCausale('breve '), ['breve ']);
  assert.deepEqual(spezzaCausale('x'.repeat(450)).map((p) => p.length), [200, 200, 50]);
});

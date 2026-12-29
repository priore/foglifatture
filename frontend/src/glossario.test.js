import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync, statSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { GLOSSARIO } from './glossario.js';

function vue(dir) {
  return readdirSync(dir).flatMap((n) => {
    const p = path.join(dir, n);
    return statSync(p).isDirectory() ? vue(p) : p.endsWith('.vue') ? [p] : [];
  });
}

test('glossario: ogni voce ha termine tecnico e testo', () => {
  for (const [k, v] of Object.entries(GLOSSARIO)) {
    assert.ok(v.tecnico && v.testo, k);
  }
});

test('glossario: ogni AiutoTermine usato nelle viste esiste', () => {
  const dir = path.dirname(fileURLToPath(import.meta.url));
  const usati = new Set();
  for (const f of vue(dir)) for (const m of readFileSync(f, 'utf8').matchAll(/<AiutoTermine termine="(\w+)"/g)) usati.add(m[1]);
  assert.ok(usati.size >= 8);
  for (const t of usati) assert.ok(GLOSSARIO[t], `termine mancante: ${t}`);
});

test('regime forfettario: l\'aiuto cita entrambe le norme con la data, valido per fatture 2026 e 2027', () => {
  assert.match(GLOSSARIO.regimeForfettario.testo, /L\.190\/2014 fino al 31\/12\/2026.*D\.Lgs\. 117\/2026 dal 1\/1\/2027/);
});

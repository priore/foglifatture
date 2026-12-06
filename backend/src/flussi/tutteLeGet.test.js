// Percorre automaticamente OGNI rotta GET delle route montate (anche quelle aggiunte in futuro) sui dati
// del modello fittizio e pretende nessun 5xx: un errore interno del server non è mai una risposta valida.
// Le rotte che per natura escono verso la rete (cambi, Gemini, blockchain) sono escluse: in sandbox non
// esce nulla verso servizi reali. I PDF devono davvero essere PDF.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { creaAmbiente } from './ambiente.js';
import { guardiaRete, watchdog } from './guardie.js';
import { popolaModello, CLI, ANNO } from './datiModello.js';

const ROUTE = {
  config: 'configRoutes', timesheet: 'timesheetRoutes', invoice: 'invoiceRoutes', forfettario: 'forfettarioRoutes',
  sdi: 'sdiRoutes', templates: 'templateRoutes', cartelleCloud: 'cartelleCloudRoutes',
};
const PREFISSO = { cartelleCloud: 'cartelle-cloud' };
const RETE = /^\/api\/forfettario\/(cambi|gemini|btc\/rw\/prezzo-storico|btc\/import)/;

let amb, guardia, ferma;
before(async () => { guardia = guardiaRete(); ferma = watchdog(240_000, 'sweep GET'); amb = await creaAmbiente({ route: Object.keys(ROUTE), statico: false }); await popolaModello(amb); });
after(async () => {
  try { assert.deepEqual([...new Set(guardia.violazioni)], [], 'chiamate di rete non consentite'); } finally { guardia.ripristina(); await ferma(); await amb?.chiudi(); }
});

async function elencaGet() {
  const out = [];
  for (const [nome, esportato] of Object.entries(ROUTE)) {
    const router = (await import(`../routes/${esportato}.js`))[esportato];
    for (const l of router.stack) if (l.route?.methods.get) out.push(`/api/${PREFISSO[nome] ?? nome}${l.route.path === '/' ? '' : l.route.path}`);
  }
  return out;
}

// Ogni segnaposto prova più valori (validi e non), per colpire sia il percorso felice sia l'input sbagliato.
const VALORI = {
  anno: [String(ANNO), String(ANNO - 1), '1999', 'abc'], mese: ['3', '12', '0', '13'], indice: ['0', '1', '9'],
  trim: ['1', '4', '7'], clienteId: [...Object.values(CLI), 'inesistente', 'x'.repeat(300)], data: [`${ANNO}-03-15`, 'oggi'],
  valuta: ['USD', 'XXX'], id: ['inesistente'],
};
function espandi(percorso) {
  let combos = [percorso];
  for (const nome of new Set([...percorso.matchAll(/:(\w+)/g)].map((m) => m[1]))) {
    const v = VALORI[nome] ?? ['x'];
    combos = combos.flatMap((p) => v.map((x) => p.replace(`:${nome}`, encodeURIComponent(x))));
  }
  return combos;
}

test('ogni rotta GET, con parametri validi e sbagliati, non risponde mai 5xx', async () => {
  const rotte = await elencaGet();
  assert.ok(rotte.length > 30, `rotte GET trovate: ${rotte.length}`);
  const errori = [];
  let chiamate = 0;
  for (const rotta of rotte) {
    if (RETE.test(rotta)) continue;
    for (const p of espandi(rotta)) {
      for (const query of ['', '?anno=', `?anno=${ANNO}`, `?anno=${ANNO - 1}`, '?anno=abc']) {
        const r = await amb.api('GET', p + query);
        chiamate++;
        if (r.stato >= 500) errori.push(`${r.stato} GET ${p}${query}: ${r.testo.slice(0, 160)}`);
        else if (r.stato === 200 && /pdf$/.test(p) && r.buffer.subarray(0, 4).toString() !== '%PDF') errori.push(`non è un PDF: ${p}${query}`);
      }
    }
  }
  assert.deepEqual(errori, [], `${errori.length} risposte 5xx su ${chiamate} chiamate`);
});

test('PDF principali: 200 e %PDF con dati validi', async () => {
  for (const p of [`/api/forfettario/dichiarazione/pdf?anno=${ANNO}`, `/api/forfettario/versamenti-stimati/${ANNO}/f24/0/pdf`]) {
    const r = await amb.api('GET', p);
    assert.equal(r.stato, 200, `${p}: ${r.testo.slice(0, 160)}`);
    assert.equal(r.buffer.subarray(0, 4).toString(), '%PDF');
  }
});

test('anno non valido su rotte forfettario: 400, mai blocco o 5xx', async () => {
  for (const p of ['/api/forfettario/versamenti-stimati?anno=abc', '/api/forfettario/dichiarazione/pdf?anno=99999', '/api/forfettario/bollo/abc']) {
    assert.equal((await amb.api('GET', p)).stato, 400, p);
  }
});

test('percorso con %-escape malformato: 400, non 500', async () => {
  for (const p of ['/api/timesheet/2026/3/%E0', '/api/invoice/2026/3/%E0', '/api/templates/%ZZ']) {
    assert.equal((await amb.api('GET', p)).stato, 400, p);
  }
});

test('clienteId con separatori di percorso: 400 su timesheet e fatture, mai lettura fuori cartella', async () => {
  for (const p of ['/api/invoice/2026/3/..%2F..%2F..%2Fconfig', '/api/invoice/2026/3/..%2F..%2F..%2Fconfig/xml', '/api/timesheet/2026/3/..%2Fx', '/api/timesheet/2026/3/a%5Cb']) {
    assert.equal((await amb.api('GET', p)).stato, 400, p);
  }
});

test('con parametri validi nessuna rotta GET rifiuta anno/mese/cliente (validazione troppo stretta)', async () => {
  const valido = { anno: String(ANNO), mese: '3', indice: '0', trim: '1', clienteId: CLI.it, data: `${ANNO}-03-15`, valuta: 'USD', id: 'x' };
  const errori = [];
  for (const rotta of await elencaGet()) {
    if (RETE.test(rotta)) continue;
    const p = rotta.replace(/:(\w+)/g, (_, n) => valido[n] ?? 'x');
    for (const query of ['', `?anno=${ANNO}`]) {
      const r = await amb.api('GET', p + query);
      if (r.stato === 400 && /^(Anno|Mese) non valido|Identificativo cliente non valido/.test(r.corpo?.errore ?? '')) errori.push(`${p}${query}: ${r.corpo.errore}`);
    }
  }
  assert.deepEqual(errori, []);
});

test('anno vuoto nella query: 400 (o assente per il default), mai un anno 0', async () => {
  assert.equal((await amb.api('GET', '/api/forfettario/dashboard?anno=')).stato, 400);
  assert.equal((await amb.api('GET', '/api/forfettario/dashboard')).stato, 200);
});

test('guardia di rete: il loopback IPv6 e 127.0.0.1 non sono violazioni, un host esterno sì', async () => {
  const g = guardiaRete();
  try {
    await fetch('http://[::1]:1/').catch(() => {});
    await fetch('http://127.0.0.1:1/').catch(() => {});
    assert.deepEqual(g.violazioni, []);
    await fetch('https://example.com/').catch(() => {});
    assert.deepEqual(g.violazioni, ['example.com']);
  } finally { g.violazioni.length = 0; g.ripristina(); }
});

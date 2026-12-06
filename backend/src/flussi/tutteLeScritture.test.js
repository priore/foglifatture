// Percorre OGNI rotta che scrive (POST/PUT/PATCH/DELETE) con corpi vuoti, null, di tipo sbagliato e
// parametri inesistenti: l'input sbagliato dell'utente deve dare 4xx, mai un errore interno 5xx.
// Esclusi: invii verso l'esterno (PEC, SDI, Gemini, blockchain, cloud) e lo spostamento della cartella dati.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { creaAmbiente } from './ambiente.js';
import { guardiaRete, watchdog } from './guardie.js';
import { popolaModello, CLI, ANNO } from './datiModello.js';

const ROUTE = {
  config: 'configRoutes', timesheet: 'timesheetRoutes', invoice: 'invoiceRoutes', forfettario: 'forfettarioRoutes',
  import: 'importRoutes', sdi: 'sdiRoutes', templates: 'templateRoutes', cartelleCloud: 'cartelleCloudRoutes',
};
const PREFISSO = { cartelleCloud: 'cartelle-cloud' };
const ESCLUSE = /invia|pec|gemini|settori-ateco\/aggiorna|import-?blockchain|btc\/import|btc\/rw\/prezzo|\/cambi(\/|$)|percorso-dati|cartelle-cloud|sdi\/(ricevute|invio|scarica)/i;
const VALORI = { anno: [String(ANNO), 'abc'], mese: ['3', '13'], indice: ['0', '9'], trim: ['1', '7'], clienteId: [CLI.it, 'inesistente', 'x'.repeat(300)], data: [`${ANNO}-03-15`], valuta: ['USD'], id: ['inesistente'] };
const CORPI = [undefined, {}, null, [], 'testo', 42, { anno: 'abc', importo: 'x', clienteId: 5, data: 'no' }];

let amb, guardia, ferma;
before(async () => { guardia = guardiaRete(); ferma = watchdog(240_000, 'sweep scritture'); amb = await creaAmbiente({ route: Object.keys(ROUTE), statico: false }); await popolaModello(amb); });
after(async () => {
  try { assert.deepEqual([...new Set(guardia.violazioni)], [], 'chiamate di rete non consentite'); } finally { guardia.ripristina(); await ferma(); await amb?.chiudi(); }
});

function espandi(percorso) {
  let combos = [percorso];
  for (const nome of new Set([...percorso.matchAll(/:(\w+)/g)].map((m) => m[1]))) {
    combos = combos.flatMap((p) => (VALORI[nome] ?? ['x']).map((x) => p.replace(`:${nome}`, encodeURIComponent(x))));
  }
  return combos;
}

test('ogni rotta di scrittura, con corpi sbagliati, non risponde mai 5xx', async () => {
  const errori = [];
  let chiamate = 0;
  const lavori = [];
  for (const [nome, esportato] of Object.entries(ROUTE)) {
    const router = (await import(`../routes/${esportato}.js`))[esportato];
    for (const l of router.stack) {
      if (!l.route) continue;
      for (const metodo of Object.keys(l.route.methods).filter((m) => m !== 'get' && m !== '_all')) {
        const rotta = `/api/${PREFISSO[nome] ?? nome}${l.route.path === '/' ? '' : l.route.path}`;
        if (!ESCLUSE.test(rotta)) lavori.push({ metodo: metodo.toUpperCase(), rotta });
      }
    }
  }
  // Le cancellazioni per ultime: non svuotano i dati seminati prima delle altre rotte.
  lavori.sort((a, b) => (a.metodo === 'DELETE') - (b.metodo === 'DELETE'));
  for (const { metodo, rotta } of lavori) {
    for (const p of espandi(rotta)) {
      for (const corpo of CORPI) {
        const r = await amb.api(metodo, p, corpo);
        chiamate++;
        if (r.stato >= 500) errori.push(`${r.stato} ${metodo} ${p} corpo=${JSON.stringify(corpo)}: ${r.testo.slice(0, 140)}`);
      }
    }
  }
  assert.ok(chiamate > 100, `chiamate eseguite: ${chiamate}`);
  assert.deepEqual([...new Set(errori)], [], `${errori.length} risposte 5xx su ${chiamate} chiamate`);
});

test('upload con corpo multipart troncato o malformato: 4xx, mai 5xx', async () => {
  const percorsi = ['/api/import/timesheet/2026/3/' + CLI.it, '/api/import/timesheet-batch/' + CLI.it];
  for (const p of percorsi) {
    for (const corpo of ['garbage', '--x\r\nContent-Disposition: form-data; name="file"; filename="a.xls"\r\n\r\nabc', '']) {
      const r = await fetch(amb.base + p, { method: 'POST', headers: { 'Content-Type': 'multipart/form-data; boundary=x' }, body: corpo });
      assert.ok(r.status >= 400 && r.status < 500, `${p} corpo=${JSON.stringify(corpo.slice(0, 20))} → ${r.status}`);
    }
  }
});

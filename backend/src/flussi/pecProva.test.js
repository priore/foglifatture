// Flusso utente «Prova connessione PEC»: usa i valori del modulo senza salvare; mai la password salvata verso un altro server.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { creaAmbiente } from './ambiente.js';

let amb;
before(async () => { amb = await creaAmbiente({ route: ['config', 'pec'] }); });
after(async () => { await amb?.chiudi(); });

async function salvaPec(pec) {
  const cfg = (await amb.api('GET', '/api/config')).corpo;
  cfg.pec = { ...cfg.pec, ...pec };
  assert.equal((await amb.api('PUT', '/api/config', cfg)).stato, 200);
}

test('senza body: usa la config salvata (compatibilità); incompleta = 400', async () => {
  await salvaPec({ smtpHost: '', imapHost: '', casellaMittente: '', passwordMittente: '' });
  const r = await amb.api('POST', '/api/pec/prova');
  assert.equal(r.stato, 400);
  assert.match(r.corpo.errore, /incompleta/);
});

test('modulo completo, non salvato: la prova parte con i suoi valori (porta locale chiusa, nessuna rete)', async () => {
  const r = await amb.api('POST', '/api/pec/prova', { pec: { smtpHost: '127.0.0.1', smtpPort: 1, smtpSecure: false, imapHost: '127.0.0.1', imapPort: 1, imapSecure: false, casellaMittente: 'a@example.com', passwordMittente: 'x' } });
  assert.equal(r.stato, 200);
  assert.equal(r.corpo.ok, false);
  assert.equal(r.corpo.passi.length, 2);
});

test('server diverso dal salvato senza password: 400, la password salvata non viene usata', async () => {
  await salvaPec({ smtpHost: 'smtp.example.com', imapHost: 'imap.example.com', casellaMittente: 'a@example.com', passwordMittente: 'segreta' });
  const r = await amb.api('POST', '/api/pec/prova', { pec: { smtpHost: '127.0.0.1' } });
  assert.equal(r.stato, 400);
  assert.match(r.corpo.errore, /password/);
});

test('valori non validi: 400', async () => {
  for (const pec of [{ smtpPort: 99999, passwordMittente: 'x' }, { smtpHost: 'a b', passwordMittente: 'x' }, { smtpSecure: 'false', passwordMittente: 'x' }]) {
    const r = await amb.api('POST', '/api/pec/prova', { pec });
    assert.equal(r.stato, 400, JSON.stringify(pec));
  }
});

test('config così come la riceve il client (password mascherata): stessi valori = usa la password salvata', async () => {
  await salvaPec({ smtpHost: '127.0.0.1', smtpPort: 1, smtpSecure: false, imapHost: '127.0.0.1', imapPort: 1, imapSecure: false, casellaMittente: 'a@example.com', passwordMittente: 'segreta' });
  const cfg = (await amb.api('GET', '/api/config')).corpo;
  const r = await amb.api('POST', '/api/pec/prova', { pec: cfg.pec });
  assert.equal(r.stato, 200);
  assert.equal(r.corpo.passi.length, 2);
});

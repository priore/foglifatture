import { test } from 'node:test';
import assert from 'node:assert/strict';
import { traduciErrorePec, uniscoPecProva } from './pecProvaService.js';

test('errori tipici tradotti in italiano', () => {
  assert.match(traduciErrorePec({ code: 'EAUTH', message: 'x' }), /Accesso rifiutato/);
  assert.match(traduciErrorePec({ authenticationFailed: true, message: 'x' }), /Accesso rifiutato/);
  assert.match(traduciErrorePec({ code: 'ENOTFOUND', message: 'x' }), /non trovato/);
  assert.match(traduciErrorePec({ code: 'ECONNREFUSED', message: 'x' }), /porta/);
  assert.match(traduciErrorePec({ code: 'ESOCKET', message: 'connect ECONNREFUSED 127.0.0.1:1' }), /porta/);
  assert.match(traduciErrorePec({ code: 'ETIMEDOUT', message: 'x' }), /timeout/);
  assert.match(traduciErrorePec(new Error('self signed certificate')), /certificato/);
  assert.equal(traduciErrorePec(new Error('boh')), 'boh');
});

test('uniscoPecProva: modulo sopra il salvato, password salvata solo se server e casella non cambiano', () => {
  const salvata = { smtpHost: 'smtp.example.com', smtpPort: 465, smtpSecure: true, imapHost: 'imap.example.com', casellaMittente: 'a@example.com', passwordMittente: 'salvata', destinatarioSdi: 'sdi@example.com' };
  // stessi valori e password vuota: resta la salvata
  assert.equal(uniscoPecProva(salvata, { smtpHost: 'smtp.example.com', passwordMittente: '' }).pec.passwordMittente, 'salvata');
  // host cambiato senza password: rifiutato
  assert.match(uniscoPecProva(salvata, { smtpHost: 'altro.example.org' }).errore, /password/);
  assert.match(uniscoPecProva(salvata, { casellaMittente: 'b@example.com' }).errore, /password/);
  // host cambiato con password: usato
  const u = uniscoPecProva(salvata, { smtpHost: ' altro.example.org ', smtpPort: '587', passwordMittente: 'nuova', destinatarioSdi: 'x@example.com' }).pec;
  assert.deepEqual([u.smtpHost, u.smtpPort, u.passwordMittente, u.destinatarioSdi], ['altro.example.org', 587, 'nuova', 'sdi@example.com']);
  // tipi non validi
  for (const f of [{ smtpHost: {} }, { smtpHost: 'a b' }, { smtpPort: 70000 }, { smtpPort: 1.5 }, { smtpSecure: 'false' }, { casellaMittente: 'a b' }]) {
    assert.match(uniscoPecProva(salvata, { ...f, passwordMittente: 'p' }).errore, /non valido/, JSON.stringify(f));
  }
  // porta come stringa, host con spazi o maiuscole nel salvato: stessa impostazione, password salvata
  const vecchia = { smtpHost: ' SMTP.Example.com ', smtpPort: '465', passwordMittente: 'salvata' };
  assert.equal(uniscoPecProva(vecchia, { smtpHost: 'smtp.example.com', smtpPort: 465, passwordMittente: '' }).pec.passwordMittente, 'salvata');
  // porte non numeriche
  for (const smtpPort of [true, [465], '0x1d1', ' 25 ', 0]) assert.match(uniscoPecProva(salvata, { smtpPort, passwordMittente: 'p' }).errore, /non valido/, String(smtpPort));
  // password mascherata = non digitata
  assert.equal(uniscoPecProva(salvata, { smtpHost: 'smtp.example.com', passwordMittente: '••••••••' }).pec.passwordMittente, 'salvata');
  assert.match(uniscoPecProva(salvata, { smtpHost: 'altro.example.org', passwordMittente: '••••••••' }).errore, /password/);
  // body assente: compatibilità
  assert.deepEqual(uniscoPecProva(salvata, undefined).pec, salvata);
  assert.equal(salvata.smtpHost, 'smtp.example.com', 'non muta l\'originale');
});

test('uniscoPecProva: configurazione salvata assente non lancia', () => {
  assert.deepEqual(uniscoPecProva(undefined, undefined).pec, {});
  assert.match(uniscoPecProva(undefined, { smtpHost: 'smtp.example.com' }).errore, /password/);
  assert.equal(uniscoPecProva(undefined, { smtpHost: 'smtp.example.com', passwordMittente: 'p' }).pec.smtpHost, 'smtp.example.com');
});

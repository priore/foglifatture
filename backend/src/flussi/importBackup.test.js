// Flusso utente: import dello storico (fatture XML singole e a lotto, ZIP) e backup cifrato
// (esporta → modifica/cancella → ripristina), con password errata, file corrotti e doppi invii.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { creaAmbiente } from './ambiente.js';
import { popolaModello, configModello, CLI, ANNO } from './datiModello.js';
import { creaZip } from '../lib/zipDiProva.js';

let amb;
before(async () => { amb = await creaAmbiente(); await popolaModello(amb); });
after(async () => { await amb.chiudi(); });

const file = (nome, contenuto) => { const fd = new FormData(); fd.append('file', new Blob([contenuto]), nome); return fd; };
const xmlDi = async (mese, cli) => (await amb.api('GET', `/api/invoice/${ANNO}/${mese}/${cli}/xml`)).testo;

// Esegue `fn` su un archivio vuoto (stesso fornitore, un solo cliente) servito dallo stesso server.
const suAmbienteVuoto = (fn) => amb.conDatiVuoti(async () => {
  const cfg = configModello(amb.radice);
  await amb.api('PUT', '/api/config', { fornitore: cfg.fornitore, sdi: cfg.sdi, clienti: [cfg.clienti[0]] });
  return fn(amb);
});

test('import storico: una fattura importata spunta «La prima fattura» di «Per iniziare»', async () => {
  const xml = await xmlDi(1, CLI.it);
  await suAmbienteVuoto(async (b) => {
    const passo = async () => (await b.api('GET', '/api/forfettario/per-iniziare')).corpo.passi.find((p) => p.id === 'fattura').fatto;
    assert.equal(await passo(), false);
    const r = await b.api('POST', '/api/import/fattura', file('IT01234567890_PERINIZ.xml', xml));
    assert.equal(r.stato, 200, r.testo.slice(0, 200));
    assert.equal(await passo(), true);
  });
});

test('import fattura XML: round-trip di una fattura emessa, segnata come storica e non rigenerabile', async () => {
  const xml = await xmlDi(1, CLI.it);
  const nome = 'IT01234567890_STORI.xml';
  await suAmbienteVuoto(async (b) => {
    const r = await b.api('POST', '/api/import/fattura', file(nome, xml));
    assert.equal(r.stato, 200, r.testo.slice(0, 200));
    assert.equal(r.corpo.numero, '1');
    assert.equal(r.corpo.importataDaStorico, true);
    const f = await b.api('GET', `/api/invoice/${ANNO}/1/${r.corpo.clienteId}`);
    assert.equal(f.stato, 200);
    const rigenera = await b.api('POST', `/api/invoice/${ANNO}/1/${r.corpo.clienteId}/genera`, { confermaSoglia: true });
    assert.equal(rigenera.stato, 409, 'fattura storica = già accettata');
  });
});

test('import: cliente sconosciuto creato dall\'anagrafica XML (mai sovrascrivendo un cliente esistente)', async () => {
  const xml = await xmlDi(1, CLI.rivalsa);
  await suAmbienteVuoto(async (b) => {
    const prima = (await b.api('GET', '/api/config')).corpo.clienti.length;
    const r = await b.api('POST', '/api/import/fattura', file('IT01234567890_NUOVO.xml', xml));
    assert.equal(r.stato, 200);
    const dopo = (await b.api('GET', '/api/config')).corpo.clienti;
    assert.equal(dopo.length, prima + 1);
    assert.ok(dopo.some((c) => c.denominazione === 'Cliente Rivalsa S.r.l.'));
  });
});

test('reimport: CAP del cliente e progressivo di invio salvati senza zeri tornano quelli dell\'XML', async () => {
  const originale = await xmlDi(1, CLI.it);
  const xml = originale.replace(/<ProgressivoInvio>[^<]*</, '<ProgressivoInvio>00007<')
    .replace(/(<CessionarioCommittente>[\s\S]*?<CAP>)[^<]*</, '$100100<');
  await suAmbienteVuoto(async (b) => {
    // Stato lasciato dagli import precedenti: progressivo e CAP senza zeri.
    const vecchia = xml.replace('>00007<', '>7<');
    const importa = async (nome, contenuto) => {
      const r = await b.api('POST', '/api/import/fattura', file(nome, contenuto));
      assert.equal(r.stato, 200, r.testo.slice(0, 200));
      return r.corpo.clienteId;
    };
    const clienteId = await importa('vecchia.xml', vecchia);
    const progressivo = async () => (await b.api('GET', `/api/invoice/${ANNO}/1/${clienteId}`)).corpo.invii[0].progressivoInvio;
    const cliente = async () => (await b.api('GET', '/api/config')).corpo.clienti.find((c) => c.id === clienteId);
    const { clienti } = (await b.api('GET', '/api/config')).corpo;
    await b.api('PUT', '/api/config', { clienti: clienti.map((c) => (c.id === clienteId ? { ...c, cap: '100' } : c)) });
    assert.deepEqual([await progressivo(), (await cliente()).cap], ['7', '100']);

    await importa('storica.xml', xml);
    assert.deepEqual([await progressivo(), (await cliente()).cap], ['00007', '00100']);

    await importa('vecchia.xml', vecchia);
    assert.equal(await progressivo(), '00007', 'un XML senza zeri non li toglie');
  });
});

test('reimport sulla stessa fattura: incassi e invii restano; un XML con altro numero non la sostituisce', async () => {
  const percorso = `/api/invoice/${ANNO}/2/${CLI.it}`;
  const prima = (await amb.api('GET', percorso)).corpo;
  assert.equal(prima.pagamenti.length, 1);
  const xml = await xmlDi(2, CLI.it);
  const conCliente = (nome, contenuto) => { const fd = file(nome, contenuto); fd.append('clienteId', CLI.it); return fd; };

  const r = await amb.api('POST', '/api/import/fattura', conCliente('stessa.xml', xml));
  assert.equal(r.stato, 200, r.testo.slice(0, 200));
  const dopo = (await amb.api('GET', percorso)).corpo;
  assert.deepEqual(dopo.pagamenti, prima.pagamenti);
  assert.equal(dopo.nettoAPagare, prima.nettoAPagare);
  assert.equal(dopo.imponibile, prima.imponibile);

  const altro = await amb.api('POST', '/api/import/fattura', conCliente('altro.xml', xml.replace(/<Numero>[^<]*<\/Numero>/, '<Numero>999</Numero>')));
  assert.equal(altro.stato, 400);
  assert.match(altro.corpo.errore, /esiste già la fattura n\./);
  assert.deepEqual((await amb.api('GET', percorso)).corpo, dopo, 'fattura invariata');
});

test('import: una nota di credito è rifiutata e non crea né modifica fatture', async () => {
  const xml = (await xmlDi(1, CLI.it)).replace('<TipoDocumento>TD01</TipoDocumento>', '<TipoDocumento>TD04</TipoDocumento>');
  await suAmbienteVuoto(async (b) => {
    const r = await b.api('POST', '/api/import/fattura', file('nc.xml', xml));
    assert.equal(r.stato, 400);
    assert.match(r.corpo.errore, /Nota di credito/);
    assert.equal((await b.api('GET', '/api/config/clienti/con-dati')).corpo.length, 0);
  });
});

test('reimport di una fattura inviata dall\'app: invii invariati, non diventa storica (quindi accettata)', async () => {
  const percorso = `/api/invoice/${ANNO}/1/${CLI.rivalsa}`;
  const prima = (await amb.api('GET', percorso)).corpo;
  assert.ok(prima.invii.length);
  assert.ok(!prima.importataDaStorico);
  const fd = file('scartata.xml', await xmlDi(1, CLI.rivalsa));
  fd.append('clienteId', CLI.rivalsa);
  assert.equal((await amb.api('POST', '/api/import/fattura', fd)).stato, 200);
  const dopo = (await amb.api('GET', percorso)).corpo;
  assert.deepEqual(dopo.invii, prima.invii);
  assert.equal(dopo.importataDaStorico, prima.importataDaStorico);
});

test('storico con numeri composti: l\'emissione continua dal progressivo e il registro resta integro', async () => {
  const xml = await xmlDi(1, CLI.it);
  await suAmbienteVuoto(async (b) => {
    for (const [anno, mese, numero] of [[2024, 1, '29/2024'], [2024, 2, '30/2024'], [2025, 1, '3/2025'], [2025, 2, '4/2025']]) {
      const storico = xml.replace(/<Numero>[^<]*<\/Numero>/, `<Numero>${numero}</Numero>`).replace(/<Data>[\d-]+</, `<Data>${anno}-0${mese}-28<`);
      assert.equal((await b.api('POST', '/api/import/fattura', file(`${anno}-${mese}.xml`, storico))).stato, 200);
    }
    const clienteId = (await b.api('GET', '/api/config')).corpo.clienti[0].id;
    const emetti = (mese, corpo = {}) => b.api('POST', `/api/invoice/${ANNO}/${mese}/${clienteId}/genera`, { confermaSoglia: true, importo: 100, descrizione: 'Prova', ...corpo });
    const r = await emetti(5);
    assert.equal(r.stato, 200, r.testo.slice(0, 200));
    assert.equal(r.corpo.numero, '5');
    assert.equal((await emetti(6)).corpo.numero, '6');
    const { readJson } = await import('../lib/jsonStore.js');
    const registro = await readJson('numerazione.json');
    assert.equal(registro.ultimoNumero, 6);
    assert.deepEqual(Object.keys(registro.numeri), ['5', '6']);
  });
});

test('numero inserito a mano: «12» è un doppione di uno storico «0012»; forme non intere rifiutate', async () => {
  const xml = (await xmlDi(1, CLI.it)).replace(/<Numero>[^<]*<\/Numero>/, '<Numero>0012</Numero>');
  await suAmbienteVuoto(async (b) => {
    assert.equal((await b.api('POST', '/api/import/fattura', file('storica.xml', xml))).stato, 200);
    const clienteId = (await b.api('GET', '/api/config')).corpo.clienti[0].id;
    const emetti = (numero) => b.api('POST', `/api/invoice/${ANNO}/5/${clienteId}/genera`, { confermaSoglia: true, importo: 100, descrizione: 'Prova', numero });
    const doppione = await emetti('12');
    assert.equal(doppione.stato, 409);
    assert.match(doppione.corpo.errore, /già usato/);
    for (const numero of ['13.0', '13/2026', '0x0D']) assert.equal((await emetti(numero)).stato, 409, numero);
    assert.equal((await emetti('13')).stato, 200);
  });
});

test('import imprevisto: nessun file, file spazzatura, fattura ricevuta, doppio import', async () => {
  assert.equal((await amb.api('POST', '/api/import/fattura', new FormData())).stato, 400);
  assert.equal((await amb.api('POST', '/api/import/fattura', file('x.xml', 'non è xml'))).stato, 400);
  assert.equal((await amb.api('POST', '/api/import/fattura', file('x.xml', '<A/>'))).stato, 400);

  const xml = await xmlDi(1, CLI.it);
  const ricevuta = xml.replaceAll('01234567890', '99999999999');
  const r = await amb.api('POST', '/api/import/fattura', file('ricevuta.xml', ricevuta));
  assert.equal(r.stato, 400);

  await suAmbienteVuoto(async (b) => {
    const a = await b.api('POST', '/api/import/fattura', file('doppia.xml', xml));
    const c = await b.api('POST', '/api/import/fattura', file('doppia.xml', xml));
    assert.equal(a.stato, 200);
    assert.ok([200, 400, 409].includes(c.stato));
    assert.equal((await b.api('GET', '/api/config/clienti/con-dati')).corpo.length, 1, 'nessun cliente duplicato');
  });
});

test('import a lotto: i file buoni passano, quelli rotti sono segnalati uno per uno', async () => {
  const buono = await xmlDi(2, CLI.it);
  await suAmbienteVuoto(async (b) => {
    const fd = new FormData();
    fd.append('file', new Blob([buono]), 'ok.xml');
    fd.append('file', new Blob(['rotto']), 'rotto.xml');
    const r = await b.api('POST', '/api/import/fattura-batch', fd);
    assert.equal(r.stato, 200);
    assert.deepEqual(r.corpo.risultati.map((x) => x.ok), [true, false]);
  });
  assert.equal((await amb.api('POST', '/api/import/fattura-batch', new FormData())).stato, 400);
});

test('import ZIP: file non zip rifiutato, senza file rifiutato', async () => {
  assert.equal((await amb.api('POST', '/api/import/zip/anteprima', file('a.zip', 'non uno zip'))).stato, 400);
  assert.equal((await amb.api('POST', '/api/import/zip/anteprima', new FormData())).stato, 400);
  assert.equal((await amb.api('POST', '/api/import/zip', new FormData())).stato, 400);
});

test('import ZIP: il reimport della stessa fattura non è segnalato, lo stesso numero in un altro mese sì', async () => {
  const xml = await xmlDi(2, CLI.it);
  const altroMese = xml.replace(/<Data>\d{4}-\d{2}/, `<Data>${ANNO}-11`);
  for (const [contenuto, atteso] of [[xml, undefined], [altroMese, /già presente/]]) {
    const r = await amb.api('POST', '/api/import/zip/anteprima', file('a.zip', creaZip([{ nome: 'f.xml', contenuto: Buffer.from(contenuto) }])));
    assert.equal(r.stato, 200, r.testo.slice(0, 200));
    if (atteso) assert.match(r.corpo.file[0].avviso, atteso);
    else assert.equal(r.corpo.file[0].avviso, undefined);
  }
  // Con un altro cliente scelto a mano l'import creerebbe un doppione: l'avviso resta.
  const scelto = file('a.zip', creaZip([{ nome: 'f.xml', contenuto: Buffer.from(xml) }]));
  scelto.append('clienteId', CLI.rivalsa);
  assert.match((await amb.api('POST', '/api/import/zip/anteprima', scelto)).corpo.file[0].avviso, /già presente/);
});

// ── Backup ─────────────────────────────────────────────────────
const stato = async () => ({
  config: (await amb.api('GET', '/api/config')).corpo.clienti.map((c) => c.id),
  fattura: (await amb.api('GET', `/api/invoice/${ANNO}/1/${CLI.it}`)).corpo,
  pagamenti: (await amb.api('GET', `/api/invoice/${ANNO}/2/${CLI.it}`)).corpo.pagamenti,
});

test('backup: esporta, rovina i dati, ripristina e tutto torna com\'era', async () => {
  const prima = await stato();
  const esporta = await amb.api('POST', '/api/backup/esporta', { password: 'password-di-prova-1' });
  assert.equal(esporta.stato, 200);
  assert.match(esporta.intestazioni.get('content-disposition'), /\.tsbk/);
  assert.ok(esporta.buffer.length > 200);
  assert.ok(!esporta.testo.includes('Studio Prova'), 'il contenuto è cifrato');

  // modifiche e cancellazioni dopo il backup
  const clienti = (await amb.api('GET', '/api/config')).corpo.clienti.filter((c) => c.id !== CLI.disattivo);
  await amb.api('PUT', '/api/config', { clienti: clienti.map((c) => ({ ...c, tariffaOraria: 1 })) });
  await amb.api('DELETE', `/api/forfettario/pagamenti/${ANNO}/2/${CLI.it}/0`);
  await amb.api('POST', `/api/forfettario/versamenti`, { data: `${ANNO}-12-01`, tipo: 'INPS', importo: 1 });

  const fd = new FormData();
  fd.append('file', new Blob([esporta.buffer]), 'backup.tsbk');
  fd.append('password', 'password-di-prova-1');
  const rip = await amb.api('POST', '/api/backup/ripristina', fd);
  assert.equal(rip.stato, 200, rip.testo.slice(0, 200));
  assert.ok(rip.corpo.fileRipristinati > 5);

  assert.deepEqual(await stato(), prima);
  assert.ok(!(await amb.api('GET', '/api/forfettario/versamenti')).corpo.some((v) => v.importo === 1 && v.tipo === 'INPS'));
});

test('backup imprevisto: password mancante/errata, file corrotto, troncato, nessun file', async () => {
  assert.equal((await amb.api('POST', '/api/backup/esporta', {})).stato, 400);
  const bk = await amb.api('POST', '/api/backup/esporta', { password: 'giusta-giusta' });
  const prima = await stato();
  const prova = (buffer, password) => { const fd = new FormData(); fd.append('file', new Blob([buffer]), 'b.tsbk'); if (password) fd.append('password', password); return amb.api('POST', '/api/backup/ripristina', fd); };
  assert.equal((await prova(bk.buffer, 'sbagliata')).stato, 400);
  assert.equal((await prova(bk.buffer)).stato, 400);
  const corrotto = Buffer.from(bk.buffer); corrotto[corrotto.length - 40] ^= 0xff;
  assert.equal((await prova(corrotto, 'giusta-giusta')).stato, 400);
  assert.equal((await prova(bk.buffer.subarray(0, 50), 'giusta-giusta')).stato, 400);
  assert.equal((await prova(Buffer.from('niente'), 'giusta-giusta')).stato, 400);
  assert.equal((await amb.api('POST', '/api/backup/ripristina', new FormData())).stato, 400);
  assert.deepEqual(await stato(), prima, 'nessun rifiuto ha toccato i dati');
});

test('impostazioni backup automatico: attivazione e disattivazione', async () => {
  const on = await amb.api('PUT', '/api/backup/impostazioni', { abilitato: true, intervalloOreMinuti: 60 });
  assert.equal(on.stato, 200);
  assert.equal(on.corpo.abilitato, true);
  const off = await amb.api('PUT', '/api/backup/impostazioni', { abilitato: false });
  assert.equal(off.corpo.abilitato, false);
});

test('import fattura con più righe: l\'imponibile è la somma di tutte le righe', async () => {
  const xml = await xmlDi(1, CLI.it);
  const [riga] = xml.match(/<DettaglioLinee>[\s\S]*?<\/DettaglioLinee>/);
  const totale = Number(riga.match(/<PrezzoTotale>([^<]+)</)[1]);
  await suAmbienteVuoto(async (b) => {
    const r = await b.api('POST', '/api/import/fattura', file('IT01234567890_DUE.xml', xml.replace(riga, riga + riga)));
    assert.equal(r.stato, 200, r.testo.slice(0, 200));
    const f = (await b.api('GET', `/api/invoice/${ANNO}/1/${r.corpo.clienteId}`)).corpo;
    assert.equal(f.imponibile, Number((totale * 2).toFixed(2)));
  });
});

test('cliente PA creato dall\'import XML: emissione rifiutata senza consumare numeri, XML fermato', async () => {
  const originale = await xmlDi(1, CLI.it);
  const [cessionario] = originale.match(/<CessionarioCommittente>[\s\S]*?<\/CessionarioCommittente>/);
  const xml = originale
    .replace(cessionario, cessionario.replace(/<IdCodice>[^<]+<\/IdCodice>/, '<IdCodice>55555555555</IdCodice>'))
    .replace(/<CodiceDestinatario>[^<]+</, '<CodiceDestinatario>UFABCD<');
  await suAmbienteVuoto(async (b) => {
    const r = await b.api('POST', '/api/import/fattura', file('IT01234567890_PA.xml', xml));
    assert.equal(r.stato, 200, r.testo.slice(0, 200));
    // /sequenza riporta solo le anomalie: il numero consumato si vede dal prossimo disponibile.
    const { prossimoNumeroInSequenza } = await import('../services/invoiceService.js');
    const prima = await prossimoNumeroInSequenza();
    const g = await b.api('POST', `/api/invoice/${ANNO}/6/${r.corpo.clienteId}/genera`, { confermaSoglia: true, importo: 200, descrizione: 'Servizi' });
    assert.equal(g.stato, 422, g.testo.slice(0, 200));
    assert.match(g.corpo.errore, /Pubblica Amministrazione/);
    const storica = `/api/invoice/${ANNO}/1/${r.corpo.clienteId}`;
    const n = await b.api('POST', `${storica}/nota-credito`, { conferma: true });
    assert.equal(n.stato, 422, n.testo.slice(0, 200));
    assert.match(n.corpo.errore, /Pubblica Amministrazione/);
    assert.equal((await b.api('GET', storica)).corpo.notaCredito ?? null, null);
    assert.equal(await prossimoNumeroInSequenza(), prima, 'nessun numero consumato');
    // Controprova: con il codice di un'azienda la stessa nota si emette e il numero avanza.
    const { clienti } = (await b.api('GET', '/api/config')).corpo;
    await b.api('PUT', '/api/config', { clienti: clienti.map((c) => (c.id === r.corpo.clienteId ? { ...c, codiceDestinatarioSdi: 'ABCDEFG' } : c)) });
    const ok = await b.api('POST', `${storica}/nota-credito`, { conferma: true });
    assert.equal(ok.stato, 200, ok.testo.slice(0, 200));
    assert.deepEqual([ok.corpo.stato, ok.corpo.residuo <= 0], ['stornata', true]);
    assert.notEqual(await prossimoNumeroInSequenza(), prima);
    await b.api('PUT', '/api/config', { clienti });
    assert.equal((await b.api('GET', `/api/invoice/${ANNO}/6/${r.corpo.clienteId}`)).stato, 404);
    // La fattura storica importata (mese 1) non si può comunque riesportare in formato privato.
    const x = await b.api('GET', `/api/invoice/${ANNO}/1/${r.corpo.clienteId}/xml`);
    assert.equal(x.stato, 422, x.testo.slice(0, 200));
    assert.match(x.corpo.dettagli.join(';'), /Pubblica Amministrazione/);
  });
});

test('import ZIP senza cartella archivio: l\'anteprima lo dice una volta sola', async () => {
  const { sdi } = (await amb.api('GET', '/api/config')).corpo;
  const zip = () => file('a.zip', creaZip([{ nome: 'IT01234567890_00001_RC_001.xml', contenuto: Buffer.from('<ns2:RicevutaConsegna/>') }]));
  const mancante = async () => (await amb.api('POST', '/api/import/zip/anteprima', zip())).corpo.archivioMancante;
  await amb.api('PUT', '/api/config', { sdi: { ...sdi, percorsoArchivio: '' } });
  try {
    assert.equal(await mancante(), true);
  } finally {
    await amb.api('PUT', '/api/config', { sdi });
  }
  assert.equal(await mancante(), false);
});

test('import ZIP con una configurazione senza la sezione SDI: l\'anteprima risponde', async () => {
  await amb.conDatiVuoti(async () => {
    const { writeJson } = await import('../lib/jsonStore.js');
    await writeJson('config.json', { fornitore: {} });
    const r = await amb.api('POST', '/api/import/zip/anteprima', file('a.zip', creaZip([{ nome: 'x_RC_001.xml', contenuto: Buffer.from('<ns2:RicevutaConsegna/>') }])));
    assert.equal(r.stato, 200, r.testo);
  });
});

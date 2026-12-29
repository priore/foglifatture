import { test } from 'node:test';
import assert from 'node:assert/strict';
import { radiceXml, classificaFile, segnalaNumeriDuplicati } from './importZipService.js';

const xml = testo => Buffer.from(`<?xml version="1.0" encoding="UTF-8"?>\n${testo}`);

test('radice con e senza prefisso namespace', () => {
  assert.equal(radiceXml(xml('<ns3:RicevutaConsegna xmlns:ns3="x"><a/></ns3:RicevutaConsegna>')), 'RicevutaConsegna');
  assert.equal(radiceXml(xml('<!-- c --><NotificaScarto versione="1.0"/>')), 'NotificaScarto');
});

test('ricevute riconosciute dal contenuto, non dal nome', () => {
  assert.deepEqual(classificaFile('qualsiasi.xml', xml('<RicevutaConsegna/>')), { tipo: 'ricevuta', codiceTipo: 'RC' });
  assert.equal(classificaFile('x.xml', xml('<NotificaScarto/>')).codiceTipo, 'NS');
  assert.equal(classificaFile('x.xml', xml('<NotificaMancataConsegna/>')).codiceTipo, 'MC');
});

test('fattura leggibile ⇒ anteprima; illeggibile o altro ⇒ ignorato con motivo', () => {
  const fattura = xml(`<p:FatturaElettronica><FatturaElettronicaHeader><DatiTrasmissione><ProgressivoInvio>A1</ProgressivoInvio></DatiTrasmissione></FatturaElettronicaHeader><FatturaElettronicaBody><DatiGenerali><DatiGeneraliDocumento>
    <Data>2025-03-10</Data><Numero>7</Numero><ImportoTotaleDocumento>100.00</ImportoTotaleDocumento>
    </DatiGeneraliDocumento></DatiGenerali><DatiBeniServizi><DettaglioLinee><Descrizione>x</Descrizione>
    <Quantita>1</Quantita><PrezzoUnitario>100</PrezzoUnitario><PrezzoTotale>100</PrezzoTotale></DettaglioLinee>
    </DatiBeniServizi></FatturaElettronicaBody></p:FatturaElettronica>`);
  const r = classificaFile('f.xml', fattura);
  assert.equal(r.tipo, 'fattura');
  assert.equal(r.anteprima.numero, '7');
  assert.equal(classificaFile('f.xml', xml('<FatturaElettronica/>')).tipo, 'ignorato');
  assert.match(classificaFile('a.xml', xml('<Altro/>')).motivo, /Altro/);
  assert.match(classificaFile('a.pdf', Buffer.from('%PDF')).motivo, /XML/);
});

test('fattura ricevuta (cedente diverso dall\'operatore) ⇒ ignorata; senza p.iva operatore non si decide', () => {
  const fattura = xml(`<p:FatturaElettronica><FatturaElettronicaHeader><DatiTrasmissione><ProgressivoInvio>A1</ProgressivoInvio></DatiTrasmissione><CedentePrestatore><DatiAnagrafici><IdFiscaleIVA><IdPaese>IT</IdPaese><IdCodice>01234567890</IdCodice></IdFiscaleIVA></DatiAnagrafici></CedentePrestatore></FatturaElettronicaHeader><FatturaElettronicaBody><DatiGenerali><DatiGeneraliDocumento>
    <Data>2025-03-10</Data><Numero>7</Numero><ImportoTotaleDocumento>100.00</ImportoTotaleDocumento>
    </DatiGeneraliDocumento></DatiGenerali><DatiBeniServizi><DettaglioLinee><Descrizione>x</Descrizione>
    <Quantita>1</Quantita><PrezzoUnitario>100</PrezzoUnitario><PrezzoTotale>100</PrezzoTotale></DettaglioLinee>
    </DatiBeniServizi></FatturaElettronicaBody></p:FatturaElettronica>`);
  assert.equal(classificaFile('f.xml', fattura, 'IT01234567890').tipo, 'fattura');
  assert.equal(classificaFile('f.xml', fattura, '1234567890').tipo, 'fattura');
  assert.match(classificaFile('f.xml', fattura, '09999999999').motivo, /ricevuta/);
  assert.equal(classificaFile('f.xml', fattura, '').tipo, 'fattura');
});

test('segnalaNumeriDuplicati: avvisa su numero in archivio o ripetuto nello ZIP', () => {
  const f = (numero) => ({ tipo: 'fattura', anteprima: { numero } });
  const r = segnalaNumeriDuplicati([f('3'), f('4'), f('4'), { tipo: 'ricevuta' }, f('x')], [{ chiave: 3 }]);
  assert.match(r[0].avviso, /già presente/);
  assert.equal(r[1].avviso, undefined);
  assert.match(r[2].avviso, /ripetuto/);
  assert.equal(r[3].avviso, undefined);
  assert.equal(r[4].avviso, undefined);
});

test('segnalaNumeriDuplicati: nessun avviso sul reimport della stessa fattura, sì su ogni altro documento', () => {
  const voce = { tipo: 'fattura', anteprima: { numero: '3', data: '2026-02-10' } };
  const doc = { chiave: 3, numero: '3', anno: 2026, mese: 2, clienteId: 'a', nota: false };
  const avviso = (documenti, cliente = 'a') => segnalaNumeriDuplicati([voce], documenti, () => cliente)[0].avviso;
  assert.equal(avviso([doc]), undefined);
  for (const altro of [{ mese: 3 }, { anno: 2025 }, { clienteId: 'b' }, { nota: true }]) assert.match(avviso([{ ...doc, ...altro }]), /già presente/, JSON.stringify(altro));
  assert.match(avviso([doc, { ...doc, mese: 5 }]), /già presente/);
  assert.match(avviso([doc], null), /già presente/);
  assert.match(avviso([{ ...doc, numero: '003' }]), /già presente/, 'il reimport rifiuterebbe «3» su «003»');
});

test('RicevutaImpossibilitaRecapito (flusso tra privati) vale come mancata consegna', () => {
  assert.equal(classificaFile('x.xml', xml('<ns3:RicevutaImpossibilitaRecapito/>')).codiceTipo, 'MC');
});

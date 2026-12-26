import { test } from 'node:test';
import assert from 'node:assert/strict';
import { descriviStatoSdi, tappaPerStato, ricevutaAttuale } from './useStatoSdi.js';

test('senza fattura, importata, mai inviata, inviata in attesa', () => {
  assert.equal(descriviStatoSdi(null), 'Fattura non ancora generata.');
  assert.match(descriviStatoSdi({ importataDaStorico: true }), /già emessa/);
  assert.equal(descriviStatoSdi({ invii: [] }), 'Non ancora inviata allo SDI.');
  assert.match(descriviStatoSdi({ invii: [{}] }), /in attesa/);
});

test('scarto con motivo, consegna, mancata consegna, ricevuta generica', () => {
  assert.match(descriviStatoSdi({ invii: [{}] }, [{ tipo: 'NS', errori: [{ descrizione: 'Codice destinatario non valido' }] }]), /Scartata dallo SDI: Codice destinatario non valido\. Correggi e reinvia/);
  assert.match(descriviStatoSdi({ invii: [{}] }, [{ tipo: 'NS' }]), /^Scartata dallo SDI\. /);
  for (const tipo of ['RC', 'DT', 'EC']) assert.equal(descriviStatoSdi({ invii: [{}] }, [{ tipo }]), 'Consegnata e accettata.');
  assert.match(descriviStatoSdi({ invii: [{}] }, [{ tipo: 'MC' }]), /comunque emessa .* cassetto fiscale\. Avvisa il cliente/);
  assert.equal(descriviStatoSdi({ invii: [{}] }, [{ tipo: 'NE', descrizione: 'Esito committente' }]), 'Esito committente');
});

test('tappa iniziale: senza fattura Prepara, scarto o attesa Emetti, incasso o fattura chiusa Incassa', () => {
  assert.equal(tappaPerStato(null), 0);
  assert.equal(tappaPerStato({ invii: [] }), 1);
  assert.equal(tappaPerStato({ invii: [{}] }), 1, 'inviata in attesa: si resta su Emetti');
  assert.equal(tappaPerStato({ invii: [{}] }, [{ tipo: 'NS' }]), 1, 'scartata: Emetti, dove si reinvia');
  assert.equal(tappaPerStato({ invii: [{}] }, [{ tipo: 'MC' }]), 2, 'mancata consegna: fattura emessa, si va su Incassa');
  assert.equal(tappaPerStato({ invii: [{}] }, [{ tipo: 'AT' }]), 2);
  assert.equal(tappaPerStato({ invii: [{}] }, [{ tipo: 'RC' }]), 2);
  assert.equal(tappaPerStato({ importataDaStorico: true }), 2);
  assert.equal(tappaPerStato({ invii: [], pagamenti: [{}] }), 2);
});

test('dopo un reinvio lo scarto precedente non vale più: si torna a «in attesa»', () => {
  const ns = { tipo: 'NS', data: '2026-03-02T10:00:00Z', errori: [{ descrizione: 'x' }] };
  const reinviata = { invii: [{ dataInvio: '2026-03-01T09:00:00Z' }, { dataInvio: '2026-03-03T09:00:00Z' }] };
  assert.equal(ricevutaAttuale(reinviata, [ns]), null);
  assert.match(descriviStatoSdi(reinviata, [ns]), /in attesa/);
  assert.equal(tappaPerStato(reinviata, [ns]), 1);
  const soloScartata = { invii: [{ dataInvio: '2026-03-01T09:00:00Z' }] };
  assert.equal(ricevutaAttuale(soloScartata, [ns]), ns, 'invio precedente allo scarto: lo scarto vale');
  assert.match(descriviStatoSdi(soloScartata, [ns]), /Scartata/);
  // una ricevuta di consegna non viene mai scavalcata da un invio più recente
  assert.equal(ricevutaAttuale(reinviata, [{ tipo: 'RC', data: '2026-03-02T10:00:00Z' }]).tipo, 'RC');
});

test('date illeggibili: la ricevuta resta valida (nessuno scarto nascosto per errore)', () => {
  const ns = { tipo: 'NS', data: 'non-una-data' };
  assert.equal(ricevutaAttuale({ invii: [{ dataInvio: '2026-03-03T09:00:00Z' }] }, [ns]), ns);
  assert.equal(ricevutaAttuale({ invii: [{}] }, [{ tipo: 'NS', data: '2026-03-02T10:00:00Z' }]).tipo, 'NS');
});

test('scarto per duplicato dopo una ricevuta di accettazione: la fattura resta emessa', () => {
  const f = { invii: [{ dataInvio: '2026-05-01T10:00:00Z' }, { dataInvio: '2026-05-02T10:00:00Z' }] };
  const ricevute = [{ tipo: 'NS', data: '2026-05-02T11:00:00Z' }, { tipo: 'MC', data: '2026-05-01T11:00:00Z' }];
  assert.match(descriviStatoSdi(f, ricevute), /Non recapitata .* comunque emessa/);
  assert.equal(tappaPerStato(f, ricevute), 2);
});

test('AT: trasmessa ma non recapitata, la fattura è emessa', () => {
  assert.match(descriviStatoSdi({ invii: [{}] }, [{ tipo: 'AT' }]), /non recapitata .* comunque emessa/);
});

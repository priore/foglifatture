import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readdirSync, readFileSync } from 'node:fs';
import Handlebars from 'handlebars';
import { usaDicitureTestoUnico } from '../../../backend/src/lib/diciture.js';
import { preparaDatiFattura } from './useTemplateData.js';

const base = {
  fornitore: { denominazione: 'Studio Prova' }, numero: '1', imponibile: 100, nettoAPagare: 100,
  pagamento: { modalita: 'MP05', iban: 'IT60X0542811101000000123456', intestatario: 'Mario Rossi', btcAddress: '', giorniScadenza: 30 },
};

test('anteprima di una fattura non ancora emessa (data vuota): nessuna eccezione, scadenza vuota', () => {
  for (const data of ['', undefined, 'non-una-data']) {
    const d = preparaDatiFattura({ ...base, data });
    assert.equal(typeof d.pagamento.scadenzaFormattata, 'string');
  }
});

test('con data valida la scadenza è la data più i giorni di scadenza', () => {
  const d = preparaDatiFattura({ ...base, data: '2026-01-31' });
  assert.match(d.pagamento.scadenzaFormattata, /02\/03\/2026|2 mar|2\/3\/2026/i);
});

test('con le rate il riquadro elenca importo e scadenza di ognuna', () => {
  const rate = [{ scadenza: '2026-02-28', importo: 60 }, { scadenza: '2026-03-31', importo: 40 }];
  const d = preparaDatiFattura({ ...base, data: '2026-01-31', rate });
  assert.equal(d.pagamento.scadenzaFormattata, 'in 2 rate: 60,00 € entro il 28/02/2026, 40,00 € entro il 31/03/2026');
  assert.equal(d.pagamento.qrEtichetta, 'Paga la prima rata con bonifico', 'il QR chiede la prima rata, non il totale');
});

test('modelli PDF: diciture fino al 2026 invariate, dal 2027 il Testo unico, senza data le precedenti', () => {
  const radice = new URL('../../../backend/src/templates-default/', import.meta.url);
  const modelli = readdirSync(radice).filter((n) => n.startsWith('fattura-'));
  assert.equal(modelli.length, 5);
  for (const nome of modelli) {
    const stampa = Handlebars.compile(readFileSync(new URL(`${nome}/layout.html`, radice), 'utf8'));
    const nuovo = stampa(preparaDatiFattura({ ...base, data: '2027-01-01' }));
    assert.match(nuovo, /art\. 234, comma 1, lett\. a\), D\.Lgs\. 19 giugno 2026, n\. 117/, nome);
    assert.match(nuovo, /art\. 235, comma 4, D\.Lgs\. 19 giugno 2026, n\. 117/, nome);
    assert.doesNotMatch(nuovo, /190\/2014/, nome);
    // Dati preparati da una versione precedente del frontend (campo assente): restano le diciture di prima.
    for (const dati of [preparaDatiFattura({ ...base, data: '2026-12-31' }), preparaDatiFattura({ ...base, data: '' }), { ...base }]) {
      const vecchio = stampa(dati);
      assert.match(vecchio, /190\/2014/, nome);
      assert.doesNotMatch(vecchio, /n\. 117/, nome);
    }
  }
});

test('modelli PDF: ritenuta e bollo dal 2027 uguali nei 5 modelli; fino al 2026 ogni modello tiene la sua dicitura', () => {
  const radice = new URL('../../../backend/src/templates-default/', import.meta.url);
  const ritenuta = "Compenso non soggetto a ritenuta d'acconto ai sensi dell'art. 235, comma 4, D.Lgs. 19 giugno 2026, n. 117: il reddito cui le somme afferiscono risulta soggetto a imposta sostitutiva.";
  const bollo = "Imposta di bollo assolta ai sensi dell'art. 6, comma 2, del DM 17 giugno 2014.";
  const intero = "Imposta di bollo assolta in modo virtuale ai sensi dell'articolo 15 del d.p.r. 642/1972 e del DM 17/06/2014.";
  const breve = "Imposta di bollo assolta in modo virtuale ove applicabile.";
  const vecchie = { default: intero, 'classico-studio': intero, 'blu-tecnico': breve, 'ligne-minimale': breve, 'verde-sobrio': breve };
  for (const [nome, vecchia] of Object.entries(vecchie)) {
    const stampa = Handlebars.compile(readFileSync(new URL(`fattura-${nome}/layout.html`, radice), 'utf8'));
    const di = (data, bolloApplicabile) => stampa(preparaDatiFattura({ ...base, data, bollo: 2, bolloApplicabile }));
    const nuovo = di('2027-01-01', true);
    assert.ok(nuovo.includes(ritenuta), nome);
    assert.ok(nuovo.includes(bollo), nome);
    assert.doesNotMatch(nuovo, /in modo virtuale|642\/1972/, nome);
    const prima = di('2026-12-31', true);
    assert.ok(prima.includes(vecchia), nome);
    assert.ok(!prima.includes(bollo), nome);
    for (const data of ['2026-12-31', '2027-01-01']) assert.doesNotMatch(di(data, false), /Imposta di bollo/, `${nome} ${data}`);
  }
});

test('modelli PDF: dal 2027 in N2.1 la causale estera sostituisce la lett. a); N2.2, Italia e 2026 invariati', () => {
  const radice = new URL('../../../backend/src/templates-default/', import.meta.url);
  const estera = 'Operazione non soggetta ad IVA ai sensi del D.Lgs. 10/2026, causale estera.';
  const di = (natura, causali) => ({ estero: true, natura, causali });
  for (const nome of readdirSync(radice).filter((n) => n.startsWith('fattura-'))) {
    const stampa = Handlebars.compile(readFileSync(new URL(`${nome}/layout.html`, radice), 'utf8'));
    const pdf = (data, trattamentoEstero) => stampa(preparaDatiFattura({ ...base, data, trattamentoEstero }));
    const n21 = pdf('2027-01-01', di('N2.1', [estera]));
    assert.ok(n21.includes(`${estera} Compenso non soggetto`), nome);
    assert.doesNotMatch(n21, /art\. 234/, nome);
    for (const vuote of [null, [''], [null]]) {
      assert.ok(pdf('2027-01-01', di('N2.1', vuote)).includes("Operazione non soggetta ad IVA per mancanza del requisito di territorialità. Compenso"), nome);
      assert.ok(pdf('2027-01-01', { estero: true, natura: 'N2.1', intrastat: true }).includes('Inversione contabile. Operazione non soggetta ad IVA'), nome);
    }
    for (const t of [null, di('N2.2', null)]) assert.equal(pdf('2027-01-01', t), pdf('2027-01-01', undefined), nome);
    assert.match(pdf('2027-01-01', null), /art\. 234, comma 1, lett\. a\)/, nome);
    assert.equal(pdf('2026-12-31', di('N2.1', [estera])), pdf('2026-12-31', null), nome);
  }
});

test('il criterio delle diciture coincide con quello del backend', () => {
  for (const data of ['2026-12-31', '2027-01-01', '', undefined, 'non-una-data']) {
    assert.equal(preparaDatiFattura({ ...base, data }).dicitureTestoUnico, usaDicitureTestoUnico(data), String(data));
  }
});

// Simulazione utente: card «Da fare» in dashboard e contatore nel menu, coerenti con i dati del modello.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { avviaUi, tappa } from './ui.js';

let ui;
before(async () => { ui = await avviaUi(); });
after(async () => { await ui.chiudi(); });

test('«Da fare»: la card elenca i gruppi dell\'API e il menu mostra lo stesso totale', async () => {
  const { page } = ui;
  const dati = (await ui.amb.api('GET', '/api/forfettario/da-fare')).corpo;
  await ui.vai('/dashboard');
  const card = page.locator('.card', { has: page.getByRole('heading', { name: 'Da fare', exact: true }) });
  await card.waitFor({ state: 'visible' });
  if (!dati.gruppi.length) {
    await card.getByText('Tutto in ordine').waitFor();
  } else {
    for (const g of dati.gruppi) await card.getByText(g.titolo).first().waitFor();
    const badge = page.locator('.nav-badge');
    await badge.waitFor({ state: 'visible' });
    assert.equal(Number(await badge.innerText()), dati.totale);
    // Un gruppo con più voci si apre e si chiude a richiesta.
    const multi = dati.gruppi.find((g) => g.voci.length > 1);
    if (multi) {
      await card.getByRole('button', { name: 'Mostra' }).first().click();
      await card.getByRole('button', { name: 'Nascondi' }).first().waitFor();
    }
  }
  ui.verificaNessunErrore();
});

test('«Da fare»: l\'azione di una voce porta alla pagina giusta', async () => {
  const { page } = ui;
  let dati = (await ui.amb.api('GET', '/api/forfettario/da-fare')).corpo;
  // Una fattura scaduta è l'unica del suo gruppo: la rende certa questo test, indipendentemente dal modello.
  // Serve una fattura già inviata e ancora aperta (una mai inviata non si chiede di incassarla).
  let v = null;
  const attivi = new Set((await ui.amb.api('GET', '/api/config')).corpo.clienti.filter((c) => c.attivo !== false).map((c) => c.id));
  for (const d of (await ui.amb.api('GET', '/api/invoice/elenco')).corpo.filter((x) => !x.nota)) {
    const f = (await ui.amb.api('GET', `/api/invoice/${d.anno}/${d.mese}/${d.clienteId}`)).corpo;
    if (attivi.has(d.clienteId) && !f.pagamenti?.length && !f.importataDaStorico && (f.invii?.some((i) => i.esitoSdi && i.esitoSdi.stato !== 'scartata') || (f.invii?.length && f.invii.at(-1).esito !== 'errore-invio' && f.invii.at(-1).esitoSdi?.stato !== 'scartata'))) { v = d; break; }
  }
  assert.ok(v, 'il modello ha una fattura inviata e aperta');
  const urlFattura = `/api/invoice/${v.anno}/${v.mese}/${v.clienteId}`;
  const originale = (await ui.amb.api('GET', urlFattura)).corpo.dataScadenzaPagamento ?? null;
  try {
    const r = await ui.amb.api('PATCH', `${urlFattura}/scadenza-pagamento`, { dataScadenzaPagamento: '2020-01-01' });
    assert.equal(r.stato, 200);
    dati = (await ui.amb.api('GET', '/api/forfettario/da-fare')).corpo;
    // Il pulsante di gruppo porta alla pagina solo con una voce: il modello non deve averne altre scadute.
  const singolo = dati.gruppi.find((g) => g.tipo === 'fatture-scadute' && g.voci.length === 1);
    assert.ok(singolo, 'gruppo con una sola voce atteso');
    await ui.vai('/dashboard');
    await page.getByRole('link', { name: new RegExp(`^${singolo.azione}`) }).first().click();
    await page.waitForURL(/\/fattura\?anno=/);
    const url = new URL(page.url());
    const v0 = singolo.voci[0];
    assert.deepEqual([url.searchParams.get('anno'), url.searchParams.get('mese'), url.searchParams.get('cliente')], [String(v0.anno), String(v0.mese), v0.clienteId]);
    await page.getByRole('heading', { name: 'Fatture', exact: true }).waitFor();
    await page.getByText(v0.cliente).first().waitFor(); // la pagina si apre sul cliente giusto
    await tappa(page, 'Emetti'); // il numero compare nel pulsante di emissione
    await page.getByText(new RegExp(`n\\. ${v0.numero}`)).first().waitFor(); // la fattura si carica dopo l'intestazione
    ui.verificaNessunErrore();
  } finally {
    await ui.amb.api('PATCH', `${urlFattura}/scadenza-pagamento`, { dataScadenzaPagamento: originale });
  }
});

test('«Da fare»: tutti i pulsanti di riga hanno stessa larghezza e stesso colore', async () => {
  const { page } = ui;
  await ui.vai('/dashboard');
  const card = page.locator('.card', { has: page.getByRole('heading', { name: 'Da fare', exact: true }) });
  await card.locator('.btn-riga').first().waitFor();
  const stili = await card.locator('.btn-riga').evaluateAll((els) => els.map((e) => `${e.getBoundingClientRect().width} ${getComputedStyle(e).color} ${getComputedStyle(e).backgroundColor}`));
  assert.ok(stili.length > 1, 'il modello lascia più di una voce');
  assert.equal(new Set(stili).size, 1, stili.join(' | '));
  ui.verificaNessunErrore();
});

// «Da fare»: riepilogo in sola lettura delle azioni in sospeso, calcolato dai dati esistenti (nessun file nuovo).
// `calcolaDaFare` è pura (riceve tutto già letto) così le regole si provano senza disco; `daFare` raccoglie i dati.
import { listMesiDisponibili, getTimesheet, calcolaRiepilogo } from './timesheetService.js';
import { listMesiFatturati, getInvoice, arricchisciStatoPagamento } from './invoiceService.js';
import { listF24 } from './f24StateService.js';
import { statoUltimoBackup } from './backupService.js';
import { getConfig } from './configService.js';
import { logger } from '../lib/logger.js';
import { esitoNormalizzato } from '../lib/esitoSdi.js';

// File illeggibile: «Da fare» lo salta ma lascia traccia nel log (altrimenti la voce sparirebbe senza segnale).
const saltato = (cosa, m, err) => {
  try { Promise.resolve(logger.warn(`Da fare: ${cosa} non letto`, { anno: m.anno, mese: m.mese, clienteId: m.clienteId, errore: err?.message ?? String(err) })).catch(() => {}); } catch { /* il log non deve far fallire «Da fare» */ }
  return null;
};

const ATTESA_LUNGA_MS = 48 * 60 * 60 * 1000; // stessa regola della Cronologia PEC
const GIORNI_F24 = 15;

const oggiRoma = (adesso = new Date()) => adesso.toLocaleDateString('en-CA', { timeZone: 'Europe/Rome' });
const aggiungiGiorni = (iso, n) => {
  const d = new Date(`${iso}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + n);
  return d.toISOString().slice(0, 10);
};
const percorsoFattura = ({ anno, mese, clienteId }) => `/fattura?anno=${anno}&mese=${mese}&cliente=${encodeURIComponent(clienteId)}`;

/**
 * @param {object} d
 * @param {Date} d.adesso
 * @param {Array<{anno,mese,clienteId,ore}>} d.mesiConOre mesi con ore registrate (clienti attivi con timesheet)
 * @param {Array<object>} d.fatture fatture salvate: { anno, mese, clienteId, numero, invii?, importataDaStorico?, nettoAPagare, pagamenti?, dataScadenzaPagamento? }
 * @param {Array<object>} d.f24 F24 generati: { id, tipo, stato, dataPagamento }
 * @param {{ fallito: boolean, errore?: string }|null} d.backup
 * @param {Map<string,string>} d.nomiClienti
 * @param {Set<string>} d.disattivati clienti disattivati: restano scarti e incassi, non le fatture mai inviate
 */
export function calcolaDaFare({ adesso = new Date(), mesiConOre = [], fatture = [], f24 = [], backup = null, nomiClienti = new Map(), disattivati = new Set() }) {
  const oggi = oggiRoma(adesso);
  const meseCorrente = oggi.slice(0, 7);
  const chiave = (x) => `${x.anno}-${String(x.mese).padStart(2, '0')}-${x.clienteId}`;
  const nome = (id) => nomiClienti.get(id) || 'Cliente';
  const fatturati = new Set(fatture.map(chiave));
  const voce = (x, extra = {}) => ({ cliente: nome(x.clienteId), anno: x.anno, mese: x.mese, clienteId: x.clienteId, percorso: percorsoFattura(x), ...extra });

  // Il mese in corso non è ancora da fatturare.
  const daFatturare = mesiConOre
    .filter((m) => m.ore > 0 && !fatturati.has(chiave(m)) && `${m.anno}-${String(m.mese).padStart(2, '0')}` < meseCorrente)
    .map((m) => voce(m, { ore: m.ore }));

  const daInviare = fatture
    .filter((f) => !f.importataDaStorico && !(f.invii?.length))
    .map((f) => voce(f, { numero: f.numero }));

  // Conta solo l'ultimo invio di ogni fattura (un rinvio sostituisce i tentativi precedenti), dagli esiti già
  // registrati nella fattura: nessuna lettura dell'archivio ricevute e nessuna scrittura.
  const statoInvio = (i) => {
    if (i.esito === 'errore-invio') return 'errore-invio';
    const esito = esitoNormalizzato(i.esitoSdi);
    if (esito?.stato === 'scartata') return 'scartata';
    if (esito) return null;
    const trascorso = new Date(adesso).getTime() - new Date(i.dataInvio).getTime();
    // Data di invio mancante o illeggibile: non si può escludere il problema, si segnala.
    return !Number.isFinite(trascorso) || trascorso > ATTESA_LUNGA_MS ? 'senza ricevuta' : null;
  };
  const daRisolvere = fatture
    // Un invio già accettato (anche non recapitato) vale per la fattura: un reinvio scartato come duplicato non va risolto.
    .map((f) => ({ f, stato: f.invii?.length && !f.invii.some((i) => esitoNormalizzato(i.esitoSdi)?.stato === 'accettata') ? statoInvio(f.invii.at(-1)) : null }))
    .filter((x) => x.stato)
    .map(({ f, stato }) => voce(f, { numero: f.numero, stato }));

  // Una fattura mai inviata, scartata o con invio fallito non è stata emessa davvero: non si chiede di incassarla (è già tra le altre voci).
  // Se un altro invio non è fallito né scartato (anche ancora senza esito) la fattura vale come emessa, anche se un rinvio è fallito.
  const consegnataPrima = (f) => (f.invii ?? []).some((i) => (i.esito ?? 'inviata') === 'inviata' && esitoNormalizzato(i.esitoSdi)?.stato !== 'scartata');
  const perChiave = new Map(fatture.map((f) => [chiave(f), f]));
  const nonEmesse = new Set([...daInviare, ...daRisolvere.filter((v) => ['scartata', 'errore-invio'].includes(v.stato))]
    .map(chiave).filter((k) => !consegnataPrima(perChiave.get(k) ?? {})));
  const scadute = fatture
    .filter((f) => !nonEmesse.has(chiave(f)))
    .map((f) => arricchisciStatoPagamento(f))
    .filter((f) => ['aperta', 'parziale'].includes(f.stato) && f.dataScadenzaPagamento && f.dataScadenzaPagamento < oggi)
    .map((f) => voce(f, { numero: f.numero, residuo: f.residuo, scadenza: f.dataScadenzaPagamento }));

  const limiteF24 = aggiungiGiorni(oggi, GIORNI_F24);
  const f24InScadenza = f24
    .filter((x) => ['da_pagare', 'programmato'].includes(x.stato) && x.dataPagamento && x.dataPagamento <= limiteF24)
    .map((x) => ({ id: x.id, tipo: x.tipo, scadenza: x.dataPagamento, scaduto: x.dataPagamento < oggi, percorso: '/versamenti-f24' }));

  const gruppi = [
    { tipo: 'mesi-da-fatturare', titolo: 'Mesi da fatturare', azione: 'Crea fattura', voci: daFatturare },
    { tipo: 'fatture-da-inviare', titolo: 'Fatture da inviare allo SDI', azione: 'Invia', voci: daInviare.filter((v) => !disattivati.has(v.clienteId)) },
    { tipo: 'fatture-da-risolvere', titolo: 'Fatture scartate o senza ricevuta', azione: 'Apri', voci: daRisolvere },
    { tipo: 'fatture-scadute', titolo: 'Fatture scadute da incassare', azione: 'Registra incasso', voci: scadute },
    { tipo: 'f24-in-scadenza', titolo: `F24 in scadenza entro ${GIORNI_F24} giorni`, azione: 'Apri F24', voci: f24InScadenza },
    ...(backup?.fallito ? [{ tipo: 'backup-fallito', titolo: 'Backup automatico non riuscito', azione: 'Apri impostazioni', voci: [{ errore: backup.errore ?? '', percorso: '/impostazioni?passo=Backup%20Automatico' }] }] : []),
  ].filter((g) => g.voci.length);

  return { gruppi, totale: gruppi.reduce((s, g) => s + g.voci.length, 0) };
}

export async function daFare(adesso = new Date()) {
  const config = await getConfig();
  const clienti = config.clienti ?? [];
  const nomiClienti = new Map(clienti.map((c) => [c.id, c.denominazione]));
  // Senza il campo `attivo` (configurazioni vecchie) il cliente vale attivo, come nel resto dell'app.
  const disattivati = new Set(clienti.filter((c) => c.attivo === false).map((c) => c.id));
  const conTimesheet = new Set(clienti.filter((c) => c.attivo !== false && c.gestione !== 'fatture').map((c) => c.id));

  const mesiTs = (await listMesiDisponibili()).filter((m) => conTimesheet.has(m.clienteId));
  // Un file illeggibile non deve far fallire tutto «Da fare» (dashboard e contatore del menu): si salta e basta.
  const mesiConOre = (await Promise.all(mesiTs.map(async (m) => {
    try {
      const riepilogo = calcolaRiepilogo(await getTimesheet(m.anno, m.mese, m.clienteId));
      return { anno: m.anno, mese: m.mese, clienteId: m.clienteId, ore: riepilogo.totaleOreDecimale };
    } catch (err) { return saltato('timesheet', m, err); }
  }))).filter(Boolean);

  const mesiFatt = await listMesiFatturati();
  const fatture = (await Promise.all(mesiFatt.map(async (m) => {
    // Solo clienti in elenco: un link su un cliente cancellato aprirebbe un altro cliente.
    if (!nomiClienti.has(m.clienteId)) return null;
    try {
      const f = await getInvoice(m.anno, m.mese, m.clienteId);
      return f && { ...f, anno: m.anno, mese: m.mese, clienteId: m.clienteId };
    } catch (err) { return saltato('fattura', m, err); }
  }))).filter(Boolean);

  return calcolaDaFare({ adesso, mesiConOre, fatture, f24: await listF24(), backup: statoUltimoBackup(), nomiClienti, disattivati });
}

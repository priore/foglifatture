import { Router } from 'express';
import { validaParametriChiave } from '../lib/parametriPercorso.js';
import { getConfig } from '../services/configService.js';
import { getTimesheet, calcolaRiepilogo } from '../services/timesheetService.js';
import { calcolaCompenso, calcolaBollo, getInvoice, saveInvoice, prossimoNumeroFattura, prossimoNumeroInSequenza, prossimoProgressivoInvio, verificaIntegritaNumerazione, verificaSequenzaPerEmissione, listMesiFatturati, elencoDocumentiRicerca, impostaScadenzaPagamento, arricchisciStatoPagamento } from '../services/invoiceService.js';
import { registraNumero } from '../services/numerazioneService.js';
import { previsioneSoglia, sogliaAnnuaVigente, tutteLeFattureRisolte, ricaviAnnoCassa } from '../services/forfettarioService.js';
import { regoleAnno } from '../services/regoleFiscaliService.js';
import { generaXmlFatturaPA, generaNomeFileXml } from '../services/fatturaPaXmlGenerator.js';
import { validaDatiFatturaPA, campiMancantiFatturaPA, eUfficioPA, ERRORE_CLIENTE_PA } from '../services/fatturaPaXmlValidator.js';
import { costruisciPagamento, normalizzaRate } from '../lib/pagamento.js';
import { impostaMetodoPagamento } from '../services/pagamentiFattureService.js';
import { trattamentoEsteroAllaData, paeseDi } from '../services/clienteEsteroService.js';
import { eDataIso } from '../lib/diciture.js';
import { inviaFatturaViaPec } from '../services/pecService.js';
import { emettiNotaCredito, fatturaDaNotaCredito } from '../services/notaCreditoService.js';
import { listaRicevutePerFattura, statoSdiFattura } from '../services/sdiRicevuteService.js';

export const invoiceRoutes = Router();
validaParametriChiave(invoiceRoutes);

// Esito della scansione della sequenza (la stessa che blocca l'emissione), per mostrarlo prima di emettere.
invoiceRoutes.get('/sequenza', async (req, res) => {
  const sequenza = await verificaSequenzaPerEmissione();
  res.json({ ok: sequenza.ok, errore: sequenza.errore ?? null, anomalie: sequenza.scan });
});

invoiceRoutes.get('/elenco', async (req, res) => {
  res.json(await elencoDocumentiRicerca());
});

invoiceRoutes.get('/', async (req, res) => {
  res.json(await listMesiFatturati());
});

// Risolve il cliente dalla config (inclusi i disattivati: cancellazione è logica,
// una fattura storica di un cliente disattivato resta leggibile/rigenerabile).
function risolviCliente(config, clienteId) {
  return config.clienti.find((c) => c.id === clienteId) ?? null;
}

function clienteNonTrovato(res) {
  return res.status(404).json({ errore: 'Cliente non trovato in configurazione' });
}

// Calcola (senza salvare) la fattura pro-forma di un mese a partire dal timesheet.
async function calcolaPrevisione(config, annoFattura, imponibile) {
  let sogliaAnnua = sogliaAnnuaVigente(null, config);
  let sogliaUscitaImmediata = 100000;
  try {
    const regole = await regoleAnno(annoFattura);
    sogliaAnnua = sogliaAnnuaVigente(regole, config);
    sogliaUscitaImmediata = regole.forfettario.sogliaUscitaImmediata ?? sogliaUscitaImmediata;
  } catch { /* usa fallback */ }
  try {
    const tutte = (await tutteLeFattureRisolte()).map(arricchisciStatoPagamento);
    const { ricaviCumulati: incassato } = await ricaviAnnoCassa(annoFattura, tutte);
    const daIncassare = tutte
      .filter((f) => f.anno === annoFattura && f.residuo > 0)
      .reduce((tot, f) => tot + f.residuo, 0);
    return previsioneSoglia({ incassato, daIncassare, importoFattura: imponibile, sogliaAnnua, sogliaUscitaImmediata, limitePersonale: config.forfettario.limitePersonale ?? 0 });
  } catch { return null; }
}

// Rivalsa INPS: cliente override (true/false) > impostazione globale forfettario.
// Restituisce l'aliquota % (0 se non attiva), dalle regole fiscali dell'anno.
async function aliquotaRivalsa(config, cliente, anno) {
  const attiva = cliente.rivalsaInps !== null && cliente.rivalsaInps !== undefined
    ? Boolean(cliente.rivalsaInps)
    : Boolean(config.forfettario.rivalsaInps);
  if (!attiva) return 0;
  let regole = null;
  try { regole = await regoleAnno(Number(anno)); } catch { /* usa fallback */ }
  return regole?.inpsGestioneSeparata?.rivalsaAliquota ?? 4;
}

// Data proposta per la fattura del mese, se non ne viene indicata una.
const dataFatturaDefault = (anno, mese) => `${anno}-${String(mese).padStart(2, '0')}-28`;

// Per i download: se l'esito non si può leggere (archivio SDI assente o illeggibile) si controlla tutto, senza fallire.
const accettataDalloSdi = (documento, config) => statoSdiFattura(documento, config)
  .then(({ stato }) => stato === 'accettata', () => false);

invoiceRoutes.get('/:anno/:mese/:clienteId/anteprima', async (req, res) => {
  const { anno, mese, clienteId } = req.params;
  const config = await getConfig();
  const cliente = risolviCliente(config, clienteId);
  if (!cliente) return clienteNonTrovato(res);
  const timesheet = await getTimesheet(Number(anno), Number(mese), clienteId);
  const riepilogo = calcolaRiepilogo(timesheet);
  const compenso = calcolaCompenso({
    totaleOre: riepilogo.totaleOreDecimale,
    tariffaOraria: cliente.tariffaOraria,
    sogliaBolloVirtuale: config.fatturazione.sogliaBolloVirtuale,
    importoBollo: config.fatturazione.importoBollo,
    rivalsaAliquota: await aliquotaRivalsa(config, cliente, anno),
  });
  const previsione = await calcolaPrevisione(config, Number(anno), compenso.imponibile);
  // `?data=`: la data scritta nel modulo, da cui dipendono le diciture estere.
  const data = /^\d{4}-\d{2}-\d{2}$/.test(req.query.data ?? '') ? req.query.data : dataFatturaDefault(anno, mese);
  const regole = await regoleAnno(Number(anno)).catch(() => null);
  const trattamentoEstero = trattamentoEsteroAllaData(cliente, regole, data);
  res.json({ anno: Number(anno), mese: Number(mese), totaleOre: riepilogo.totaleOreDecimale, ...compenso, previsione, data, trattamentoEstero });
});

// Calcola (senza salvare) bollo/netto per una fattura manuale a importo libero, senza timesheet.
invoiceRoutes.get('/:anno/:mese/:clienteId/anteprima-manuale', async (req, res) => {
  const importo = Number(req.query.importo);
  if (!Number.isFinite(importo) || importo <= 0) {
    return res.status(400).json({ errore: 'Importo non valido' });
  }
  const config = await getConfig();
  const cliente = risolviCliente(config, req.params.clienteId);
  if (!cliente) return clienteNonTrovato(res);
  const compenso = calcolaBollo(
    Number(importo.toFixed(2)),
    config.fatturazione.sogliaBolloVirtuale,
    config.fatturazione.importoBollo,
    await aliquotaRivalsa(config, cliente, req.params.anno)
  );
  const previsione = await calcolaPrevisione(config, Number(req.params.anno), compenso.imponibile);
  res.json({ anno: Number(req.params.anno), mese: Number(req.params.mese), ...compenso, previsione });
});

invoiceRoutes.get('/:anno/:mese/:clienteId', async (req, res) => {
  const { anno, mese, clienteId } = req.params;
  const invoice = await getInvoice(Number(anno), Number(mese), clienteId);
  if (!invoice) return res.status(404).json({ errore: 'Fattura non ancora generata per questo mese' });
  res.json(arricchisciStatoPagamento(invoice));
});

// Termine di pagamento pattuito col cliente: sempre modificabile, anche a fattura già
// accettata da SDI (dato commerciale, non fiscale — non passa da /genera).
invoiceRoutes.patch('/:anno/:mese/:clienteId/scadenza-pagamento', async (req, res) => {
  const { anno, mese, clienteId } = req.params;
  try {
    const invoice = await impostaScadenzaPagamento(Number(anno), Number(mese), clienteId, req.body.dataScadenzaPagamento);
    res.json(arricchisciStatoPagamento(invoice));
  } catch (err) {
    res.status(404).json({ errore: err.message });
  }
});

// Metodo di un incasso già registrato (`indice` nell'elenco pagamenti); vuoto lo toglie.
invoiceRoutes.patch('/:anno/:mese/:clienteId/pagamenti/:indice', async (req, res) => {
  const { anno, mese, clienteId, indice } = req.params;
  try {
    res.json(await impostaMetodoPagamento(Number(anno), Number(mese), clienteId, Number(indice), req.body.metodo));
  } catch (err) {
    res.status(400).json({ errore: err.message });
  }
});

// Le emissioni vanno una alla volta: la numerazione è unica e due richieste ravvicinate (doppio click)
// leggerebbero lo stesso «prossimo numero»; la seconda, riallineandosi, lascerebbe un buco in sequenza.
// ponytail: coda in memoria, vale per un solo processo server (come il resto dell'app).
let codaEmissioni = Promise.resolve();
function inCoda(gestore) {
  return (req, res, next) => {
    const esito = codaEmissioni.then(() => gestore(req, res, next));
    codaEmissioni = esito.catch(() => {});
    return esito;
  };
}

// Genera e salva la fattura definitiva del mese (numero, data, importi congelati).
invoiceRoutes.post('/:anno/:mese/:clienteId/genera', inCoda(async (req, res) => {
  const { anno, mese, clienteId } = req.params;
  const config = await getConfig();
  const cliente = risolviCliente(config, clienteId);
  if (!cliente) return clienteNonTrovato(res);
  // Prima della numerazione: una fattura che non potrà mai partire non deve consumare un numero.
  if (eUfficioPA(cliente)) return res.status(422).json({ errore: ERRORE_CLIENTE_PA });
  // Disattivato: si rigenera una fattura esistente, non se ne crea una nuova.
  if (cliente.attivo === false && !(await getInvoice(Number(anno), Number(mese), clienteId))) {
    return res.status(409).json({ errore: 'Cliente disattivato: riattivalo in Clienti per creare una fattura nuova' });
  }

  const manuale = req.body.importo != null;
  let compenso, oreTotali, tariffaOraria, descrizioneDefault;

  // Regole fiscali per l'anno: lette una sola volta, usate da rivalsa INPS e trattamento estero.
  let regole = null;
  try { regole = await regoleAnno(Number(anno)); } catch { /* usa fallback */ }

  const rivalsaAliquota = await aliquotaRivalsa(config, cliente, anno);

  if (manuale) {
    const importo = Number(req.body.importo);
    if (!Number.isFinite(importo) || importo <= 0) {
      return res.status(400).json({ errore: 'Importo non valido' });
    }
    compenso = calcolaBollo(
      Number(importo.toFixed(2)),
      config.fatturazione.sogliaBolloVirtuale,
      config.fatturazione.importoBollo,
      rivalsaAliquota
    );
    oreTotali = null;
    tariffaOraria = null;
    descrizioneDefault = null;
    if (!req.body.descrizione) {
      return res.status(400).json({ errore: 'Descrizione obbligatoria per fattura manuale' });
    }
  } else {
    const timesheet = await getTimesheet(Number(anno), Number(mese), clienteId);
    const riepilogo = calcolaRiepilogo(timesheet);
    compenso = calcolaCompenso({
      totaleOre: riepilogo.totaleOreDecimale,
      tariffaOraria: cliente.tariffaOraria,
      sogliaBolloVirtuale: config.fatturazione.sogliaBolloVirtuale,
      importoBollo: config.fatturazione.importoBollo,
      rivalsaAliquota,
    });
    oreTotali = riepilogo.totaleOreDecimale;
    tariffaOraria = cliente.tariffaOraria;
    descrizioneDefault = `Servizi di Informatica prestati per vs. Azienda conto terzi per un totale di ${riepilogo.totaleOreDecimale.toFixed(2)} ore mensili.`;
  }

  // Formato "Numero" a norma FatturaPA: progressivo numerico puro, senza barra/anno
  // (più compatibile con lo SDI secondo esperienza pregressa con formati misti).
  const sequenza = await verificaSequenzaPerEmissione();
  if (!sequenza.ok) return res.status(409).json({ errore: sequenza.errore, tipo: 'numerazione', anomalie: sequenza.scan });

  const numero = req.body.numero ?? await prossimoNumeroFattura(Number(anno), Number(mese), clienteId);

  const integrita = await verificaIntegritaNumerazione(Number(anno), Number(mese), clienteId, numero);
  if (!integrita.valido) {
    return res.status(409).json({ errore: integrita.errore });
  }

  const data = req.body.data ?? dataFatturaDefault(anno, mese);
  const descrizione = req.body.descrizione ?? descrizioneDefault;

  // Rigenerare una fattura (es. dopo modifica ore/importo) non deve perdere lo storico
  // degli invii/tentativi già fatti verso SDI: si riusa quello della fattura esistente.
  const esistente = await getInvoice(Number(anno), Number(mese), clienteId);

  // Una fattura accettata dallo SDI è emessa e non più modificabile per legge: eventuali
  // errori si correggono solo con nota di variazione, mai riscrivendo l'originale
  // (Circolare Agenzia Entrate 13/E/2018; principio di diritto n.17/2020).
  if (esistente) {
    const { stato } = await statoSdiFattura(esistente, config);
    if (stato === 'accettata') {
      return res.status(409).json({ errore: 'Fattura già accettata dallo SDI: non può essere rigenerata. Per correggere un errore, emetti una nota di variazione.' });
    }
  }

  // Rate congelate alla generazione. Senza `rate` nel corpo restano quelle della fattura esistente, finché tornano
  // col nuovo netto: se l'importo cambia senza nuove rate si torna al pagamento unico.
  let rate = null;
  if (req.body.rate !== undefined) {
    try { rate = normalizzaRate(req.body.rate, compenso.nettoAPagare, data); } catch (err) { return res.status(400).json({ errore: err.message }); }
    // Senza IBAN né indirizzo BTC la fattura non ha dati di pagamento: le rate non comparirebbero da nessuna parte.
    if (rate && !costruisciPagamento(config, cliente)) return res.status(400).json({ errore: 'Per il pagamento a rate configura prima IBAN o indirizzo Bitcoin in Impostazioni' });
  } else {
    try { rate = normalizzaRate(esistente?.rate, compenso.nettoAPagare, data); } catch { /* non tornano più: pagamento unico */ }
  }

  // Controllo soglia FP-028 + FP-002: avviso vicino all'80%, blocco+conferma oltre 85k, blocco+conferma sopra 100k.
  // Salta il controllo se la fattura è già esistente (rigenerazione) o se l'utente ha già confermato.
  if (!esistente && !req.body.confermaSoglia) {
    try {
      const annoFattura = Number(anno);
      const sogliaAnnua = sogliaAnnuaVigente(regole, config);
      const sogliaUscitaImmediata = regole?.forfettario?.sogliaUscitaImmediata ?? 100000;
      const tutte = (await tutteLeFattureRisolte()).map(arricchisciStatoPagamento);
      const { ricaviCumulati: incassato } = await ricaviAnnoCassa(annoFattura, tutte);
      const daIncassare = tutte
        .filter((f) => f.anno === annoFattura && f.residuo > 0)
        .reduce((tot, f) => tot + f.residuo, 0);
      const previsione = previsioneSoglia({
        incassato,
        daIncassare,
        importoFattura: compenso.imponibile,
        sogliaAnnua,
        sogliaUscitaImmediata,
        limitePersonale: config.forfettario.limitePersonale ?? 0,
      });
      if (previsione.livelloUscita === 'uscitaImmediata') {
        return res.status(409).json({
          errore: `Attenzione: con questa fattura supereresti i ${sogliaUscitaImmediata.toLocaleString('it-IT')} €. Se incassata nell'anno, il regime forfettario cessa immediatamente e l'IVA è dovuta già da questa fattura. Confermare per procedere.`,
          tipo: 'soglia100',
          previsione,
        });
      }
      if (previsione.livelloSoglia === 'oltre' || previsione.livelloLimitePersonale === 'oltre') {
        return res.status(409).json({
          errore: `Attenzione: con questa fattura supereresti la soglia annua (${sogliaAnnua.toLocaleString('it-IT')} €${previsione.livelloLimitePersonale === 'oltre' ? ` o il tuo limite personale di ${config.forfettario.limitePersonale.toLocaleString('it-IT')} €` : ''}). L'anno prossimo potresti uscire dal regime forfettario. Confermare per procedere.`,
          tipo: 'soglia85',
          previsione,
        });
      }
    } catch { /* errore nel calcolo previsionale: non bloccare la generazione */ }
  }

  const invoice = {
    anno: Number(anno), mese: Number(mese), clienteId, numero, data, descrizione,
    oreTotali, tariffaOraria,
    ...compenso,
    invii: esistente?.invii ?? [],
    dataPagamento: esistente?.dataPagamento ?? null,
    // Vecchio formato (solo `dataPagamento`): migrato qui, un `[]` perderebbe l'incasso.
    pagamenti: arricchisciStatoPagamento(esistente)?.pagamenti ?? [],
    dataScadenzaPagamento: esistente?.dataScadenzaPagamento ?? null,
    rate,
    // Congelati al momento della generazione, come oreTotali/tariffaOraria: la clausola
    // di ammissione pagamento BTC (art.1197 c.c.) è pattuita all'emissione, non va letta
    // live da cliente ad ogni download XML/PDF — l'XML già trasmesso a SDI è immutabile
    //. La registrazione dell'incasso BTC vero e
    // proprio resta indipendente e sempre possibile in qualsiasi momento successivo.
    pagamentoBtc: Boolean(cliente.pagamentoBtc) || (cliente.modalitaPagamento || config.fatturazione.modalitaDefault) === 'BTC',
    causaleBtc: cliente.causaleBtc ?? '',
    // Congelato alla generazione (come la clausola BTC): l'XML già trasmesso non cambia se
    // si modifica l'IBAN in Impostazioni. null = né IBAN né indirizzo BTC configurati.
    pagamento: costruisciPagamento(config, cliente),
    // Valuta della fattura: congelata alla generazione. null = EUR (default).
    // Il cambio è "quantità di valuta per 1 euro" (convenzione Banca d'Italia).
    valutaFattura: (() => {
      const codice = (req.body.valutaCodice ?? '').toUpperCase();
      if (!codice || codice === 'EUR') return null;
      const cambio = Number(req.body.valutaCambio);
      if (!Number.isFinite(cambio) || cambio <= 0) return null;
      return {
        codice,
        cambio,
        // Finiscono in una Causale XML (massimo 200 caratteri): fonte breve, data solo ISO.
        fonte: String(req.body.valutaFonte || 'Banca d\'Italia').slice(0, 40),
        dataQuotazione: /^\d{4}-\d{2}-\d{2}$/.test(req.body.valutaDataQuotazione ?? '') ? req.body.valutaDataQuotazione : data,
      };
    })(),
    // Congelato alla generazione: Natura IVA, diciture e dati anagrafici per clienti esteri.
    // null = cliente IT o regole non disponibili: trattamento ordinario forfettario.
    trattamentoEstero: trattamentoEsteroAllaData(cliente, regole, data),
  };
  // Numero proposto dall'app e preso nel frattempo da un altro dispositivo: ci si riallinea e si passa al successivo libero.
  const automatico = req.body.numero == null && !await getInvoice(Number(anno), Number(mese), clienteId);
  for (let tentativo = 0; ; tentativo++) {
    try {
      await registraNumero(invoice.numero, { anno: Number(anno), mese: Number(mese), clienteId });
      break;
    } catch (err) {
      if (!automatico || tentativo >= 4) return res.status(409).json({ errore: err.message });
      await verificaSequenzaPerEmissione();
      invoice.numero = await prossimoNumeroInSequenza();
    }
  }
  await saveInvoice(Number(anno), Number(mese), clienteId, invoice);
  res.json(arricchisciStatoPagamento(invoice));
}));

// Progressivo dell'ultimo tentativo di invio, o del prossimo mai ancora fatto (fattura
// generata ma non ancora inviata): usato per nome file XML scaricabile "in anteprima".
function ultimoProgressivoONuovo(invoice) {
  const ultimo = invoice.invii?.at(-1)?.progressivoInvio;
  return ultimo ?? null;
}

// Dati anagrafici ancora vuoti che bloccano XML e invio: la vista li chiede in un solo popup prima di scaricare o inviare.
invoiceRoutes.get('/:anno/:mese/:clienteId/dati-mancanti', async (req, res) => {
  const config = await getConfig();
  const cliente = risolviCliente(config, req.params.clienteId);
  if (!cliente) return clienteNonTrovato(res);
  res.json({ clienteDenominazione: cliente.denominazione, clienteEstero: paeseDi(cliente) !== 'IT', mancanti: campiMancantiFatturaPA({ fornitore: config.fornitore, cliente }) });
});

// Genera l'XML FatturaPA della fattura già salvata e lo restituisce come download.
// Rispecchia l'ultimo tentativo di invio già effettuato (stesso ProgressivoInvio/nome
// file); se non è mai stata inviata, usa il progressivo che /invia-pec assegnerebbe.
invoiceRoutes.get('/:anno/:mese/:clienteId/xml', async (req, res) => {
  const { anno, mese, clienteId } = req.params;
  const config = await getConfig();
  const cliente = risolviCliente(config, clienteId);
  if (!cliente) return clienteNonTrovato(res);
  const invoice = await getInvoice(Number(anno), Number(mese), clienteId);
  if (!invoice) return res.status(404).json({ errore: 'Genera prima la fattura del mese' });

  const validazione = validaDatiFatturaPA({ fornitore: config.fornitore, cliente, fattura: invoice, accettata: await accettataDalloSdi(invoice, config) });
  if (!validazione.valido) {
    return res.status(422).json({ errore: 'Dati fattura non conformi a FatturaPA', dettagli: validazione.errori });
  }

  const progressivoInvio = ultimoProgressivoONuovo(invoice) ?? prossimoProgressivoInvio();
  const xml = generaXmlFatturaPA({
    fornitore: config.fornitore,
    cliente,
    fattura: { ...invoice, progressivoInvio },
  });
  const nomeFile = generaNomeFileXml(config.fornitore, progressivoInvio);

  res.setHeader('Content-Type', 'application/xml; charset=utf-8');
  res.setHeader('Content-Disposition', `attachment; filename="${nomeFile}"`);
  res.send(xml);
});

// Invia l'XML alla PEC del Sistema di Interscambio. Ogni chiamata (primo invio o
// reinvio dopo scarto/mancata consegna) consuma un nuovo ProgressivoInvio: evita che
// SDI rifiuti il reinvio come duplicato (stesso identificativo trasmissione già visto).
invoiceRoutes.post('/:anno/:mese/:clienteId/invia-pec', async (req, res) => {
  const { anno, mese, clienteId } = req.params;
  const config = await getConfig();
  const cliente = risolviCliente(config, clienteId);
  if (!cliente) return clienteNonTrovato(res);
  const invoice = await getInvoice(Number(anno), Number(mese), clienteId);
  if (!invoice) return res.status(404).json({ errore: 'Genera prima la fattura del mese' });

  const validazione = validaDatiFatturaPA({ fornitore: config.fornitore, cliente, fattura: invoice });
  if (!validazione.valido) {
    return res.status(422).json({ errore: 'Dati fattura non conformi a FatturaPA', dettagli: validazione.errori });
  }

  const progressivoInvio = prossimoProgressivoInvio();
  const xml = generaXmlFatturaPA({ fornitore: config.fornitore, cliente, fattura: { ...invoice, progressivoInvio } });
  const nomeFile = generaNomeFileXml(config.fornitore, progressivoInvio);

  const risultato = await inviaFatturaViaPec(config.pec, { nomeFile, contenutoXml: xml });
  invoice.invii = [...(invoice.invii ?? []), {
    progressivoInvio,
    dataInvio: new Date().toISOString(),
    esito: risultato.inviato ? 'inviata' : 'errore-invio',
    errore: risultato.errore ?? null,
  }];
  await saveInvoice(Number(anno), Number(mese), clienteId, invoice);
  res.json(risultato);
});

// Timeline ricevute SDI già archiviate su disco per questa fattura (inviata/consegnata/scartata),
// cercate per ognuno dei ProgressivoInvio usati nei tentativi di invio (non solo l'ultimo:
// dopo uno scarto e reinvio, la ricevuta di scarto resta sul progressivo precedente).
invoiceRoutes.get('/:anno/:mese/:clienteId/ricevute-sdi', async (req, res) => {
  const { anno, mese, clienteId } = req.params;
  const config = await getConfig();
  const invoice = await getInvoice(Number(anno), Number(mese), clienteId);
  if (!invoice) return res.status(404).json({ errore: 'Genera prima la fattura del mese' });

  const progressivi = invoice.invii?.length ? invoice.invii.map((i) => i.progressivoInvio) : [];
  const risultati = await Promise.all(progressivi.map((progressivoInvio) => {
    const prefisso = generaNomeFileXml(config.fornitore, progressivoInvio).replace(/\.xml$/i, '');
    return listaRicevutePerFattura(config.sdi.percorsoArchivio, prefisso);
  }));
  res.json(risultati.flat().sort((a, b) => b.data.localeCompare(a.data)));
});

// Nota di credito TD04 a storno di una fattura già accettata dallo SDI. Azione fiscale:
// richiede `conferma: true` esplicito nel body, mai innescabile da automatismi/agenti.
invoiceRoutes.post('/:anno/:mese/:clienteId/nota-credito', async (req, res) => {
  const { anno, mese, clienteId } = req.params;
  if (req.body.conferma !== true) return res.status(400).json({ errore: 'Conferma esplicita richiesta' });
  const config = await getConfig();
  // Anche la nota di credito consuma un numero della sequenza: stesso blocco dell'emissione.
  if (eUfficioPA(risolviCliente(config, clienteId))) return res.status(422).json({ errore: ERRORE_CLIENTE_PA });
  const invoice = await getInvoice(Number(anno), Number(mese), clienteId);
  if (!invoice) return res.status(404).json({ errore: 'Fattura non trovata' });
  const { stato } = await statoSdiFattura(invoice, config);
  if (stato !== 'accettata') {
    return res.status(409).json({ errore: 'La nota di credito si emette solo per una fattura accettata dallo SDI: finché non lo è, rigenera la fattura.' });
  }
  try {
    res.json(arricchisciStatoPagamento(await emettiNotaCredito(Number(anno), Number(mese), clienteId, req.body)));
  } catch (err) {
    res.status(400).json({ errore: err.message });
  }
});

// Carica fattura + nota + cliente, validando i dati FatturaPA della nota. Risponde da sé in caso di errore.
async function preparaNotaCredito(req, res, { download = false } = {}) {
  const { anno, mese, clienteId } = req.params;
  const config = await getConfig();
  const cliente = risolviCliente(config, clienteId);
  if (!cliente) { clienteNonTrovato(res); return null; }
  const invoice = await getInvoice(Number(anno), Number(mese), clienteId);
  if (!invoice?.notaCredito) { res.status(404).json({ errore: 'Nessuna nota di credito per questa fattura' }); return null; }
  let regole = null;
  // Regole dell'anno della nota, che può essere successivo a quello della fattura stornata.
  const dataNota = invoice.notaCredito.data;
  try { regole = await regoleAnno(Number(eDataIso(dataNota) ? dataNota.slice(0, 4) : anno)); } catch { /* restano le diciture della fattura */ }
  const nota = fatturaDaNotaCredito(invoice, regole, cliente);
  // Solo per il download conta l'esito della nota (non della fattura stornata): l'invio controlla tutto.
  const accettata = download && await accettataDalloSdi(invoice.notaCredito, config);
  const validazione = validaDatiFatturaPA({ fornitore: config.fornitore, cliente, fattura: nota, accettata });
  if (!validazione.valido) {
    res.status(422).json({ errore: 'Dati nota di credito non conformi a FatturaPA', dettagli: validazione.errori });
    return null;
  }
  return { config, cliente, invoice, nota };
}

invoiceRoutes.get('/:anno/:mese/:clienteId/nota-credito/xml', async (req, res) => {
  const p = await preparaNotaCredito(req, res, { download: true });
  if (!p) return;
  const progressivoInvio = p.invoice.notaCredito.invii.at(-1)?.progressivoInvio ?? prossimoProgressivoInvio();
  const xml = generaXmlFatturaPA({ fornitore: p.config.fornitore, cliente: p.cliente, fattura: { ...p.nota, progressivoInvio } });
  res.setHeader('Content-Type', 'application/xml; charset=utf-8');
  res.setHeader('Content-Disposition', `attachment; filename="${generaNomeFileXml(p.config.fornitore, progressivoInvio)}"`);
  res.send(xml);
});

invoiceRoutes.post('/:anno/:mese/:clienteId/nota-credito/invia-pec', async (req, res) => {
  const p = await preparaNotaCredito(req, res);
  if (!p) return;
  const progressivoInvio = prossimoProgressivoInvio();
  const xml = generaXmlFatturaPA({ fornitore: p.config.fornitore, cliente: p.cliente, fattura: { ...p.nota, progressivoInvio } });
  const risultato = await inviaFatturaViaPec(p.config.pec, { nomeFile: generaNomeFileXml(p.config.fornitore, progressivoInvio), contenutoXml: xml });
  p.invoice.notaCredito.invii.push({
    progressivoInvio,
    dataInvio: new Date().toISOString(),
    esito: risultato.inviato ? 'inviata' : 'errore-invio',
    errore: risultato.errore ?? null,
  });
  await saveInvoice(p.invoice.anno, p.invoice.mese, p.invoice.clienteId, p.invoice);
  res.json(risultato);
});

invoiceRoutes.get('/:anno/:mese/:clienteId/nota-credito/ricevute-sdi', async (req, res) => {
  const { anno, mese, clienteId } = req.params;
  const config = await getConfig();
  const invoice = await getInvoice(Number(anno), Number(mese), clienteId);
  if (!invoice?.notaCredito) return res.status(404).json({ errore: 'Nessuna nota di credito per questa fattura' });
  const risultati = await Promise.all(invoice.notaCredito.invii.map(({ progressivoInvio }) => {
    const prefisso = generaNomeFileXml(config.fornitore, progressivoInvio).replace(/\.xml$/i, '');
    return listaRicevutePerFattura(config.sdi.percorsoArchivio, prefisso);
  }));
  res.json(risultati.flat().sort((a, b) => b.data.localeCompare(a.data)));
});

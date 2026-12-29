// Promemoria giornaliero: una fattura scartata dallo SDI e non ancora reinviata va corretta
// e ritrasmessa entro 5 giorni dalla notifica di scarto (Circolare Agenzia Entrate 13/E/2018),
// altrimenti è considerata non emessa e scattano le sanzioni per tardiva fatturazione.
// Stesso pattern setInterval di reminderService.js/sdiRicevuteService.js: rilegge la config
// a ogni giro, sempre attivo (non è una preferenza opzionale, è compliance fiscale).
import { notifica } from '../lib/notifier.js';
import { listMesiFatturati, getInvoice, saveInvoice } from './invoiceService.js';
import { statoSdiFattura } from './sdiRicevuteService.js';
import { logger } from '../lib/logger.js';

const GIORNI_LIMITE_RIEMISSIONE = 5;
const MS_GIORNO = 24 * 60 * 60 * 1000;

// Giorno di calendario italiano (AAAA-MM-GG).
const giornoRoma = (data = new Date()) => data.toLocaleDateString('en-CA', { timeZone: 'Europe/Rome' });

let timer = null;

export function avviaPromemoriaScartoSdi(getConfig, intervalloMinuti = 60) {
  fermaPromemoriaScartoSdi();
  const intervalloMs = Math.max(1, intervalloMinuti) * 60 * 1000;
  timer = setInterval(() => controllaPromemoriaScartoSdi(getConfig), intervalloMs);
}

// Un giro del promemoria (usato anche dai lavori in background del core embedded, senza timer).
export async function controllaPromemoriaScartoSdi(getConfig) {
  const config = await getConfig();
  const chiaveOggi = giornoRoma();

  try {
    const chiavi = await listMesiFatturati();
    for (const { anno, mese, clienteId } of chiavi) {
      // Un try per fattura: un file illeggibile non deve fermare i promemoria delle altre.
      try {
        const invoice = await getInvoice(anno, mese, clienteId);
        if (!invoice || invoice.ultimaNotificaScartoSdi === chiaveOggi) continue;

        const { stato, data } = await statoSdiFattura(invoice, config);
        if (stato !== 'scartata') continue;

        // Giorni di calendario italiani, escluso quello di ricezione (date a mezzanotte UTC: immuni al cambio d'ora).
        const ricezione = new Date(data ?? NaN);
        const giorniTrascorsi = (Date.parse(chiaveOggi) - Date.parse(giornoRoma(ricezione))) / MS_GIORNO;
        const residui = GIORNI_LIMITE_RIEMISSIONE - giorniTrascorsi;
        let messaggio = `Fattura n.${invoice.numero} scartata da SDI: ${residui} giorni residui per correggere e reinviare.`;
        if (residui === 0) messaggio = `Fattura n.${invoice.numero} scartata da SDI: il termine per correggere e reinviare scade oggi.`;
        if (residui < 0) messaggio = `Fattura n.${invoice.numero} scartata da ${giorniTrascorsi} giorni: termine di ${GIORNI_LIMITE_RIEMISSIONE} giorni per la riemissione SUPERATO, rischio sanzione per tardiva fatturazione.`;
        // Esito senza data leggibile: si ricorda lo scarto senza contare i giorni.
        if (Number.isNaN(ricezione.getTime())) messaggio = `Fattura n.${invoice.numero} scartata da SDI: correggi e reinvia entro ${GIORNI_LIMITE_RIEMISSIONE} giorni dalla notifica di scarto.`;
        notifica('Fattura scartata da SDI', messaggio);

        await saveInvoice(anno, mese, clienteId, { ...invoice, ultimaNotificaScartoSdi: chiaveOggi });
      } catch (err) {
        logger.error('Errore promemoria scarto SDI', { anno, mese, clienteId, errore: err.message });
      }
    }
  } catch (err) {
    logger.error('Errore promemoria scarto SDI', { errore: err.message });
  }
}

export function fermaPromemoriaScartoSdi() {
  if (timer) clearInterval(timer);
  timer = null;
}

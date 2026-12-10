// «Per iniziare»: checklist di avvio calcolata in sola lettura dalla configurazione e dalle fatture esistenti (nessun file nuovo).
// `calcolaPerIniziare` è pura (riceve tutto già letto) così le regole si provano senza disco; `perIniziare` raccoglie i dati.
import { getConfig } from './configService.js';
import { listMesiFatturati } from './invoiceService.js';

// getConfig aggiunge sempre un cliente vuoto: conta solo un cliente con la denominazione compilata.
const compilato = (v) => typeof v === 'string' && v.trim() !== '';

/**
 * @param {object} d
 * @param {object} d.config configurazione completa (fornitore, clienti, pec, backup)
 * @param {number} d.fatture mesi con una fattura salvata, comprese le importate dallo storico: conta solo se è zero o no
 */
export function calcolaPerIniziare({ config, fatture = 0 }) {
  config ??= {};
  const f = config.fornitore ?? {};
  const pec = config.pec ?? {};
  const backup = config.backup ?? {};
  const passi = [
    { id: 'dati', titolo: 'I tuoi dati', descrizione: 'Ragione sociale, partita IVA e regime fiscale', fatto: compilato(f.denominazione) && compilato(f.partitaIva) && compilato(f.regimeFiscale), percorso: '/impostazioni?passo=Fornitore', azione: 'Compila' },
    { id: 'cliente', titolo: 'Il primo cliente', descrizione: 'Chi fatturi e a che tariffa', fatto: (config.clienti ?? []).some((c) => c.attivo !== false && compilato(c.denominazione)), percorso: '/clienti', azione: 'Aggiungi' },
    { id: 'pec', titolo: 'La casella PEC', descrizione: 'Per inviare le fatture allo SDI; poi prova la connessione', fatto: compilato(pec.smtpHost) && compilato(pec.casellaMittente) && compilato(pec.passwordMittente), percorso: '/impostazioni?passo=PEC', azione: 'Configura' },
    { id: 'backup', titolo: 'Il backup automatico', descrizione: 'Una copia cifrata dei tuoi dati', fatto: backup.abilitato === true && compilato(backup.percorsoDestinazione), percorso: '/impostazioni?passo=Backup%20Automatico', azione: 'Attiva' },
    { id: 'fattura', titolo: 'La prima fattura', descrizione: 'Creala dalle ore registrate, oppure importa quelle già emesse', fatto: fatture > 0, percorso: '/fattura', azione: 'Crea fattura', alternativa: { azione: 'Importa storico', percorso: '/importa-storico' } },
  ];
  const completati = passi.filter((p) => p.fatto).length;
  // La card toglie il passo «backup» dove il dispositivo non lo supporta e ricalcola da sé: il conteggio è informativo.
  return { passi, completati, totale: passi.length };
}

export async function perIniziare() {
  const [config, mesi] = await Promise.all([getConfig(), listMesiFatturati()]);
  return calcolaPerIniziare({ config, fatture: mesi.length });
}

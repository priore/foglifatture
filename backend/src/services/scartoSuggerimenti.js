// Messaggi aggiuntivi per specifici codici di scarto SDI ricorrenti, oltre al
// suggerimento ufficiale già presente nella notifica NS: solo testo esplicativo,
// nessuna correzione automatica sui dati — i dati fiscali (P.IVA/CF/numerazione)
// restano sempre sotto controllo umano, si mostra solo dove guardare.
const MESSAGGI_PER_CODICE = {
  '00300': 'IdCodice non valido nel campo IdTrasmittente/DatiTrasmissione: verificare che sia il Codice Fiscale del fornitore, non la Partita IVA.',
  '00301': 'Partita IVA del fornitore (cedente/prestatore) non valida o non registrata presso l\'Agenzia delle Entrate: controllare il valore in Impostazioni > Fornitore.',
  '00305': 'Partita IVA del cliente non valida: controllare il valore nella scheda del cliente in Clienti.',
  '00403': 'Data fattura successiva alla data di ricezione da parte dello SDI: impostare una data non futura e rigenerare la fattura.',
  '00404': 'Fattura duplicata: per lo SDI esiste già una fattura con questo numero. Controlla in Fatture e Corrispettivi: se è questa stessa fattura ed è già accettata, non serve inviarla di nuovo. Altrimenti il numero è di un\'altra fattura: rigenerare e reinviare non risolve, chiedi al commercialista prima di riemetterla, indicando il numero e il codice 00404.',
  '00002': 'Nome file/progressivo di trasmissione già usato presso SDI per questo fornitore (anche da invii di anni fa o di altri gestionali). Reinviare genera automaticamente un nuovo progressivo casuale.',
};

/**
 * @returns {string | null}
 */
export function messaggioPerCodice(codice) {
  return MESSAGGI_PER_CODICE[codice] ?? null;
}

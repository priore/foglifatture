// Dove sta la fattura nel percorso verso lo SDI, in parole semplici: decide l'ultima ricevuta archiviata (la più recente per prima).
export const TIPI_ACCETTAZIONE_SDI = new Set(['RC', 'DT', 'EC']);

// Ricevuta che vale adesso: uno scarto o una mancata consegna non contano più se la fattura è stata reinviata dopo.
export function ricevutaAttuale(fattura, ricevute = []) {
  const r = ricevute[0];
  const ultimoInvio = fattura?.invii?.at(-1)?.dataInvio;
  // Le date sono ISO con fuso (dataInvio dal server, data ricevuta dalla PEC); se una non si legge, la ricevuta resta valida.
  const tInvio = Date.parse(ultimoInvio);
  const tRicevuta = Date.parse(r?.data);
  if (r && ['NS', 'MC'].includes(r.tipo) && tInvio > tRicevuta) return null;
  return r ?? null;
}

export function descriviStatoSdi(fattura, ricevute = []) {
  if (!fattura) return 'Fattura non ancora generata.';
  if (fattura.importataDaStorico) return 'Importata dallo storico: già emessa.';
  const r = ricevutaAttuale(fattura, ricevute);
  if (r?.tipo === 'NS') return `Scartata dallo SDI${r.errori?.[0]?.descrizione ? `: ${r.errori[0].descrizione}` : ''}. Correggi e reinvia.`;
  if (TIPI_ACCETTAZIONE_SDI.has(r?.tipo)) return 'Consegnata e accettata.';
  if (r?.tipo === 'MC') return 'Non recapitata al destinatario: la fattura è comunque emessa e disponibile nel suo cassetto fiscale. Avvisa il cliente.';
  if (r) return r.descrizione || 'Ricevuta dallo SDI.';
  return fattura.invii?.length ? 'Inviata, in attesa della ricevuta dello SDI.' : 'Non ancora inviata allo SDI.';
}

// Tappa su cui aprire la pagina Fattura: 0 Prepara, 1 Emetti, 2 Incassa. Incassa solo quando c'è un incasso o la fattura è chiusa
// (accettata o importata); scarti, mancate consegne e invii in attesa si gestiscono in Emetti, dove si vede lo stato
// (una mancata consegna è già emessa: lì si legge cosa fare, non si reinvia in automatico).
export function tappaPerStato(fattura, ricevute = []) {
  if (!fattura) return 0;
  const chiusa = fattura.importataDaStorico || TIPI_ACCETTAZIONE_SDI.has(ricevutaAttuale(fattura, ricevute)?.tipo);
  return fattura.pagamenti?.length || chiusa ? 2 : 1;
}

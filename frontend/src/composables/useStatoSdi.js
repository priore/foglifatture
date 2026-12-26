// Dove sta la fattura nel percorso verso lo SDI, in parole semplici: decide l'ultima ricevuta archiviata (la più recente per prima).
// MC/AT: lo SDI ha accettato il file ma non ha potuto recapitarlo; la fattura è emessa (stessa regola del backend).
export const TIPI_ACCETTAZIONE_SDI = new Set(['RC', 'DT', 'EC', 'MC', 'AT']);

// Ricevuta che vale adesso: uno scarto non conta più se la fattura è stata reinviata dopo.
export function ricevutaAttuale(fattura, ricevute = []) {
  // Una ricevuta di accettazione (anche non recapitata) vale per la fattura: un reinvio scartato come duplicato non la annulla.
  const r = ricevute.find((x) => TIPI_ACCETTAZIONE_SDI.has(x.tipo)) ?? ricevute[0];
  const ultimoInvio = fattura?.invii?.at(-1)?.dataInvio;
  // Le date sono ISO con fuso (dataInvio dal server, data ricevuta dalla PEC); se una non si legge, la ricevuta resta valida.
  const tInvio = Date.parse(ultimoInvio);
  const tRicevuta = Date.parse(r?.data);
  if (r && r.tipo === 'NS' && tInvio > tRicevuta) return null;
  return r ?? null;
}

export function descriviStatoSdi(fattura, ricevute = []) {
  if (!fattura) return 'Fattura non ancora generata.';
  if (fattura.importataDaStorico) return 'Importata dallo storico: già emessa.';
  const r = ricevutaAttuale(fattura, ricevute);
  if (r?.tipo === 'NS') return `Scartata dallo SDI${r.errori?.[0]?.descrizione ? `: ${r.errori[0].descrizione}` : ''}. Correggi e reinvia.`;
  if (r?.tipo === 'MC') return 'Non recapitata al destinatario: la fattura è comunque emessa e disponibile nel suo cassetto fiscale. Avvisa il cliente.';
  if (r?.tipo === 'AT') return 'Trasmessa ma non recapitata al destinatario: la fattura è comunque emessa. Avvisa il cliente.';
  if (TIPI_ACCETTAZIONE_SDI.has(r?.tipo)) return 'Consegnata e accettata.';
  if (r) return r.descrizione || 'Ricevuta dallo SDI.';
  return fattura.invii?.length ? 'Inviata, in attesa della ricevuta dello SDI.' : 'Non ancora inviata allo SDI.';
}

// Tappa su cui aprire la pagina Fattura: 0 Prepara, 1 Emetti, 2 Incassa. Incassa solo quando c'è un incasso o la fattura è chiusa
// (accettata, anche non recapitata, o importata); scarti e invii in attesa si gestiscono in Emetti, dove si vede lo stato.
export function tappaPerStato(fattura, ricevute = []) {
  if (!fattura) return 0;
  const chiusa = fattura.importataDaStorico || TIPI_ACCETTAZIONE_SDI.has(ricevutaAttuale(fattura, ricevute)?.tipo);
  return fattura.pagamenti?.length || chiusa ? 2 : 1;
}

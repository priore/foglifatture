// Diciture del regime forfettario: dal Testo unico (D.Lgs. 117/2026) per le fatture con data dal 1 gennaio 2027.
// Conta la data del documento, non quella di oggi. Il frontend (PDF) ne ha una copia in useTemplateData.js.
export const eDataIso = (data) => /^\d{4}-\d{2}-\d{2}$/.test(data ?? '');

export function usaDicitureTestoUnico(dataDocumento) {
  return eDataIso(dataDocumento) && dataDocumento >= '2027-01-01';
}

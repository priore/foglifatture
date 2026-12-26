// Etichetta della card Scadenze fiscali in base al provider AI che ha risposto (`fonte` del backend).
// Solo Gemini e Claude cercano sul web: ogni altra risposta va presentata come da confermare.
const CON_RICERCA_WEB = { 'gemini-api': 'Gemini', 'claude-api': 'Claude' };

export function etichettaFonteScadenze(fonte) {
  if (!fonte || fonte === 'base') return null;
  const nome = CON_RICERCA_WEB[fonte];
  if (nome) return { testo: `verificato via ${nome}`, titolo: `Proroghe/importi verificati via ${nome} con ricerca web` };
  return { testo: 'da confermare', titolo: 'Proroghe proposte da un assistente AI senza ricerca web: confermare le date' };
}

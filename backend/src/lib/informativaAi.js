// Cascata AI e consenso: unica fonte per router, servizi e informativa a schermo. Senza import: la usa anche il frontend.

// In ordine di tentativo. `tipo`: 'api' (servizio con chiave), 'cli' (programma installato sul computer), 'locale'.
export const PROVIDER_AI = [
  { id: 'gemini-api', nome: 'Gemini (API con chiave)', destinatario: 'Google', tipo: 'api' },
  { id: 'agy-cli', nome: 'Gemini da riga di comando (agy)', destinatario: 'Google', tipo: 'cli' },
  { id: 'gh-copilot', nome: 'GitHub Copilot da riga di comando (gh copilot)', destinatario: 'GitHub', tipo: 'cli' },
  { id: 'claude-api', nome: 'Claude (API con chiave)', destinatario: 'Anthropic', tipo: 'api' },
  { id: 'groq-api', nome: 'Groq (API con chiave)', destinatario: 'Groq', tipo: 'api' },
  { id: 'llm-locale', nome: 'Modello locale (Ollama o LM Studio)', destinatario: 'un programma sul computer o sul server indicato nelle impostazioni', tipo: 'locale' },
];

// Da aggiornare quando cambia ciò che il consenso copre: i consensi dati al testo precedente non valgono più.
export const VERSIONE_CONSENSO_AI = '2026-12-29';

export const consensoAiValido = (config) => config?.ai?.autorizzaDatiFiscali === true
  && config.ai.versioneConsenso === VERSIONE_CONSENSO_AI;

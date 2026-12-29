// Formati it-IT condivisi dalle viste (funzioni pure, nessuno stato).
export const MESI_BREVI = ['Gen', 'Feb', 'Mar', 'Apr', 'Mag', 'Giu', 'Lug', 'Ago', 'Set', 'Ott', 'Nov', 'Dic'];

export function formattaEuro(valore) {
  return new Intl.NumberFormat('it-IT', { style: 'currency', currency: 'EUR' }).format(valore ?? 0);
}

// Data ISO (AAAA-MM-GG) come la scrive DateField: GG/MM/AAAA.
export const dataIt = (iso) => (iso ? String(iso).slice(0, 10).split('-').reverse().join('/') : '');

// Esito di «Invia email al cliente»: `compositore` e `condivisione` arrivano dal guscio dell'app, gli altri dal backend desktop.
const ESITI_EMAIL = {
  'mail-app-mac': 'Bozza aperta in Mail con allegato pronto',
  compositore: 'Messaggio aperto con il PDF allegato: controllalo e invialo',
  condivisione: 'Posta non disponibile: salva o condividi il PDF dalla finestra aperta e allegalo a un\'email',
};
export const esitoInvioEmail = ({ messaggio, modalita }) => messaggio ?? ESITI_EMAIL[modalita]
  ?? 'PDF salvato e rivelato nel file manager: trascinalo nella mail appena aperta';

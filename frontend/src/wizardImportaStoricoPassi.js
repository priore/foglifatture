// Etichette delle sezioni di Importa storico: usate da ImportaStoricoView.vue per la tabbar superiore.
export const PASSI_IMPORTA_STORICO = ['Timesheet da Excel', 'Fattura da XML', 'Pagamenti fatture', 'Esporta backup', 'Ripristina backup'];
// Primo passo del backup: nel menu «Importa dati» sono i passi prima, «Backup e ripristino» questo e i successivi.
export const PASSO_BACKUP = PASSI_IMPORTA_STORICO.indexOf('Esporta backup');

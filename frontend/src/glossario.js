// Glossario condiviso dei termini tecnici: l'etichetta in italiano semplice sta nella vista, il termine tecnico resta qui
// nell'aiuto «?» (AiutoTermine), perché il commercialista lo usa. Un solo file di testi riusato da tutte le viste.
export const GLOSSARIO = {
  txid: { tecnico: 'TXID', testo: 'Il codice di 64 caratteri che identifica un pagamento Bitcoin sulla blockchain. Lo trovi nel tuo wallet o su un block explorer.' },
  satoshi: { tecnico: 'Satoshi', testo: 'Importo in satoshi, la più piccola unità di Bitcoin: 100.000.000 satoshi = 1 BTC.' },
  dataCambio: { tecnico: 'ISO 8601', testo: 'Formato AAAA-MM-GGThh:mm:ss, per esempio 2026-03-31T10:30:00.' },
  datiPagamento: { tecnico: 'DatiPagamento', testo: 'Blocco DatiPagamento del file XML: modalità, IBAN e scadenza stampati in fattura.' },
  regimeForfettario: { tecnico: 'RF19 · regime forfettario', testo: 'Codice RF19 nel file XML. Riferimento di legge: art.1 commi 54–89 L.190/2014 fino al 31/12/2026, artt. 232–243 D.Lgs. 117/2026 dal 1/1/2027.' },
  ateco: { tecnico: 'ATECO · ISA', testo: 'Il codice ATECO classifica la tua attività e determina il coefficiente di redditività. Gli ISA sono gli indici di affidabilità fiscale collegati.' },
  lifo: { tecnico: 'LIFO', testo: 'Metodo LIFO: si considerano venduti prima i bitcoin acquistati per ultimi. Serve a calcolare la plusvalenza.' },
  mcp: { tecnico: 'server MCP', testo: 'Server MCP (Model Context Protocol) in sola lettura: permette ad altri assistenti AI di consultare i dati.' },
  smtp: { tecnico: 'SMTP', testo: 'Server SMTP: la posta in uscita della casella PEC, usata per inviare le fatture.' },
  imap: { tecnico: 'IMAP', testo: 'Server IMAP: la posta in arrivo della casella PEC, letta per scaricare le ricevute dello SDI.' },
};

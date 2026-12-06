// Indirizzo o TXID mascherato: primi e ultimi 10 caratteri (regola unica dell'import e del registro BTC).
export const maschera = (a) => (a && a.length > 22 ? `${a.slice(0, 10)}…${a.slice(-10)}` : a ?? '');

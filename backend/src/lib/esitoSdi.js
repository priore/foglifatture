// Fino alla 1.17 una mancata consegna (MC) o attestazione di trasmissione (AT) veniva salvata come «scartata»:
// letta ovunque come accettata (tipo conservato), così i dati già registrati e sincronizzati restano validi.
export const esitoNormalizzato = (e) => (e?.stato === 'scartata' && (e.tipo === 'MC' || e.tipo === 'AT') ? { ...e, stato: 'accettata' } : e);

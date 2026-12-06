// Errori causati dal client (JSON malformato, parametro non valido, corpo troppo grande...): risposta 4xx, mai 500.
// Solo gli errori NOTI come lato client: quelli creati da erroreParametro (`client`) e quelli di body-parser
// (`type` + `expose`). Un errore con `status` 4xx che arriva da un servizio esterno (Dropbox, Gemini, fetch...)
// resta un 500 registrato nel log: non è un errore dell'operatore.
export function rispostaErroreClient(err) {
  if (err?.code === 'LIMIT_FILE_SIZE') return { stato: 413, errore: 'File troppo grande: supera la dimensione massima consentita per questo import' };
  // Corpo multipart troncato o malformato (errori del parser busboy, senza status): errore di chi carica il file.
  if (err?.name === 'MulterError' || /^(Unexpected end of form|Malformed (part|urlencoded)|Multipart:|Part terminated early|Unexpected end of multipart)/i.test(err?.message ?? '')) return { stato: 400, errore: 'Caricamento file non valido' };
  if (err?.type === 'entity.parse.failed') return { stato: 400, errore: 'Corpo della richiesta non valido: JSON atteso' };
  // Percorso con %-escape malformato (es. /%E0): Express lancia URIError con status 400.
  if (err instanceof URIError && err.status === 400) return { stato: 400, errore: 'Parametro nell\'indirizzo non valido' };
  const stato = err?.status;
  if (!Number.isInteger(stato) || stato < 400 || stato >= 500) return null;
  if (err.client === true || (err.expose === true && typeof err.type === 'string')) return { stato, errore: err.message };
  return null;
}

// Corpo assente: Express 5 lascia req.body undefined, le route destrutturano req.body, quindi si porta a {}.
export function corpoPredefinito(req, _res, next) {
  req.body ??= {};
  next();
}

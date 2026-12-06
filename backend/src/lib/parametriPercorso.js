// Parametri che finiscono nel nome di un file (anno-mese-clienteId): validati prima di toccare il disco.
// Senza controllo "NaN-03-x" creava file spazzatura e un clienteId con "../" scriveva fuori dalla cartella.
// Anni plausibili (1900-2099): "0005" o "9999" non sono mai un anno fiscale e falserebbero i calcoli sulle date.
export const ANNO_RE = /^(19|20)\d{2}$/;
export const MESE_RE = /^(0?[1-9]|1[0-2])$/;
// Identificativo cliente: vecchi archivi e import possono avere id non UUID, quindi si escludono solo i caratteri che
// uscirebbero dal nome file o sono riservati su Windows (separatori, NUL, controlli, <>:"|?*) e il vuoto.
export const CLIENTE_ID_RE = /^[^/\\\0<>:"|?*\x00-\x1f]{1,128}$/;
const MAX_BYTE_CLIENTE_ID = 200; // il nome file ha un limite in BYTE (255 su APFS/ext4): 128 caratteri multibyte lo supererebbero
export const clienteIdValido = (id) => typeof id === 'string' && CLIENTE_ID_RE.test(id) && Buffer.byteLength(id, 'utf8') <= MAX_BYTE_CLIENTE_ID;

export function erroreParametro(messaggio) {
  return Object.assign(new Error(messaggio), { status: 400, expose: true, client: true });
}

export function verificaChiaveMese(anno, mese, clienteId) {
  if (!ANNO_RE.test(String(anno))) throw erroreParametro('Anno non valido: 1900-2099');
  if (!MESE_RE.test(String(mese))) throw erroreParametro('Mese non valido: da 1 a 12');
  if (!clienteIdValido(clienteId)) throw erroreParametro('Identificativo cliente non valido');
}

// Per router.param: risponde 400 se il valore non rispetta la regola.
export const paramValido = (re, messaggio) => (_req, res, next, valore) => (re.test(valore) ? next() : res.status(400).json({ errore: messaggio }));

// Installa su un router la validazione di :anno, :mese, :clienteId (chiave di file anno-mese-clienteId).
export function validaParametriChiave(router) {
  router.param('anno', paramValido(ANNO_RE, 'Anno non valido: 1900-2099'));
  router.param('mese', paramValido(MESE_RE, 'Mese non valido: da 1 a 12'));
  router.param('clienteId', (_req, res, next, valore) => (clienteIdValido(valore) ? next() : res.status(400).json({ errore: 'Identificativo cliente non valido' })));
}

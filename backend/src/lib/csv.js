// CSV con virgolette; separatore tra , ; tab scelto sulla prima riga. Un'apertura di virgolette
// senza una chiusura a fine campo vale come testo: non deve inghiottire le righe successive.
// Con `multiriga: false` (un record per riga, come gli estratti conto) nemmeno un a capo può stare
// tra virgolette: una virgoletta in fondo a una riga successiva non vale come chiusura.
export function parseCsv(testo, { multiriga = true } = {}) {
  const t = testo.replace(/^\uFEFF/, '');
  const prima = t.split(/\r?\n/, 1)[0];
  const sep = [';', '\t'].reduce((m, s) => (prima.split(s).length > prima.split(m).length ? s : m), ',');
  const righe = [];
  let riga = [];
  let cella = '';
  let iniziata = false; // la cella ha già un carattere diverso da spazio (evita di rileggerla a ogni virgoletta)
  let tra = false;
  let apertura = -1;
  let primaDellApertura = '';
  const comeTesto = new Set();
  const chiudiRiga = () => {
    riga.push(cella);
    cella = '';
    iniziata = false;
    if (riga.some((x) => x.trim() !== '')) righe.push(riga.map((x) => x.trim()));
    riga = [];
  };
  // Dentro le virgolette non si chiude nessuna riga: per annullare l'apertura basta tornare lì.
  const annullaApertura = () => {
    comeTesto.add(apertura);
    cella = primaDellApertura;
    iniziata = false;
    tra = false;
    return apertura - 1;
  };
  const fineCampo = (i) => {
    let j = i;
    while (t[j] === ' ') j++;
    return j >= t.length || t[j] === sep || t[j] === '\n' || t[j] === '\r';
  };
  for (let i = 0; i <= t.length; i++) {
    const c = t[i];
    if (i === t.length) {
      if (tra) i = annullaApertura();
    } else if (tra) {
      if (!multiriga && (c === '\n' || c === '\r')) i = annullaApertura();
      else if (c !== '"') cella += c;
      else if (t[i + 1] === '"') { cella += '"'; i++; }
      else if (fineCampo(i + 1)) tra = false;
      else i = annullaApertura(); // chiusura a metà campo
    } else if (c === '"' && !comeTesto.has(i) && !iniziata) { // solo a inizio campo
      tra = true;
      iniziata = true;
      apertura = i;
      primaDellApertura = cella;
    } else if (c === sep) { riga.push(cella); cella = ''; iniziata = false; } else if (c === '\n' || c === '\r') {
      if (c === '\r' && t[i + 1] === '\n') i++;
      chiudiRiga();
    } else {
      cella += c;
      iniziata ||= c.trim() !== '';
    }
  }
  chiudiRiga();
  return righe;
}

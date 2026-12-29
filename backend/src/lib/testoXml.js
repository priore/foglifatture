// Testi per l'XML FatturaPA: i tipi String*Latin dello schema ammettono solo Basic Latin e Latin-1 Supplement
// (NumeroCivico solo Basic Latin). Qui si sostituiscono i caratteri tipografici con l'equivalente ammesso;
// ciò che resta fuori (nomi come Škoda) non si traslittera: lo blocca il validatore.
// Vale solo per l'XML: dati salvati, PDF ed email restano come scritti.
export function testoXml(testo) {
  return String(testo ?? '')
    .normalize('NFC')
    .replace(/[\u2018\u2019\u201a\u201b\u2032\u02bc]/g, "'")
    .replace(/[\u201c-\u201f\u2033]/g, '"')
    .replace(/[\u2010-\u2015\u2212]/g, '-')
    .replace(/\u2026/g, '...')
    .replace(/\u20ac/g, 'EUR')
    // Spazi e separatori Unicode diventano uno spazio. LF, CR, TAB, NEL e spazio non separabile sono ammessi
    // dallo schema (che è normalizedString) e restano come scritti.
    .replace(/[\v\f\u2028\u2029]|(?!\u00a0)\p{Zs}/gu, ' ');
}

// Causale è lunga al massimo 200 caratteri e si può ripetere: si divide tra le parole.
export function spezzaCausale(testo, max = 200) {
  let resto = testoXml(testo);
  const parti = [];
  // CR+LF vale un carattere solo per il parser XML.
  while (resto.replace(/\r\n/g, '\n').length > max) {
    const spazio = Math.max(...[' ', '\n', '\t'].map((c) => resto.lastIndexOf(c, max)));
    const taglio = spazio > 0 ? spazio : max;
    parti.push(resto.slice(0, taglio).trimEnd());
    resto = resto.slice(taglio).trimStart();
  }
  parti.push(resto);
  return parti.filter(Boolean);
}

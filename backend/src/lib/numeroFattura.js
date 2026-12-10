// Numeri fattura: l'app emette progressivi di sole cifre, ma lo storico importato può avere anche
// forme come «12/2025», «2025/12» o «FPR 12/25».

const SOLE_CIFRE = /^\d+$/;
const ANNO_PER_ESTESO = /^(19|20)\d\d$/;

// Identità del numero, per riconoscere i doppioni: «0012» e «12» sono lo stesso numero,
// «12/2025» e «12/2026» no.
export function chiaveNumero(numero) {
  const s = String(numero ?? '').trim();
  return SOLE_CIFRE.test(s) ? Number(s) : s.toUpperCase();
}

// Un sezionale «lettera + cifra» a sé stante («S1», «V2»), da ignorare se c'è un altro numero.
const SEZIONALE = /(?<![\p{L}\d])[A-Za-z]\d(?![\p{L}\d])/gu;
const gruppiSenzaAnnoEsteso = (s) => (s.match(/\d+/g) ?? []).filter((g) => !ANNO_PER_ESTESO.test(g));

// Progressivo da cui continua la sequenza, o null se non c'è. Nelle forme composte si scartano
// l'anno per esteso e, se restano più gruppi, le due cifre dell'anno del documento: vale il primo
// fuori dal sezionale, altrimenti il primo in assoluto.
export function progressivoNumero(numero, anno) {
  const s = String(numero ?? '').trim();
  if (SOLE_CIFRE.test(s)) return Number(s);
  const annoBreve = String(Number(anno) % 100).padStart(2, '0');
  const fuoriSezionale = gruppiSenzaAnnoEsteso(s.replace(SEZIONALE, ' ')).find((g) => g !== annoBreve);
  if (fuoriSezionale !== undefined) return Number(fuoriSezionale);
  const gruppi = gruppiSenzaAnnoEsteso(s);
  const senzaAnno = gruppi.length > 1 ? gruppi.filter((g) => g !== annoBreve) : gruppi;
  const scelto = senzaAnno[0] ?? gruppi[0];
  return scelto === undefined ? null : Number(scelto);
}

// Progressivi che contano per la sequenza di un insieme di documenti ({ numero, anno }). Le forme composte
// ripartono ogni anno: valgono solo quelle dell'anno più recente che ne ha. Le sole cifre valgono sempre.
export function progressiviSequenza(documenti) {
  const letti = documenti
    .map((d) => ({ anno: d.anno, composto: typeof chiaveNumero(d.numero) !== 'number', n: progressivoNumero(d.numero, d.anno) }))
    .filter((d) => d.n !== null);
  const ultimoAnno = Math.max(...letti.filter((d) => d.composto).map((d) => d.anno));
  return letti.filter((d) => !d.composto || d.anno === ultimoAnno).map((d) => d.n);
}

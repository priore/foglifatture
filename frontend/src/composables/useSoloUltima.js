// Per caricamenti che si possono accavallare: vale solo la risposta dell'ultima richiesta.
// const nuova = soloUltima(); const attuale = nuova(); await …; if (!attuale()) return;
export function soloUltima() {
  let n = 0;
  return () => {
    const mia = ++n;
    return () => mia === n;
  };
}

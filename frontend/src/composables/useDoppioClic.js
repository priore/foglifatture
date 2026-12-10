// Doppio clic su un pulsante di popup: il popup è già chiuso quando arriva il secondo clic, che premerebbe la
// pagina sotto. Vale per tutti i popup (.cal-overlay): si scarta il seguito di un clic il cui popup non c'è più.
export function installaScartoDoppioClic(finestra = window) {
  let popup = null;
  const filtra = (e) => {
    if (e.detail > 1 && popup && !popup.isConnected) { e.stopImmediatePropagation(); e.preventDefault(); return; }
    if (e.type === 'click') popup = e.target.closest?.('.cal-overlay') ?? null;
  };
  finestra.addEventListener('click', filtra, true);
  finestra.addEventListener('dblclick', filtra, true);
}

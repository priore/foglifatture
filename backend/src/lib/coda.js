// Coda in memoria: le operazioni passate alla stessa coda girano una alla volta, anche se una fallisce.
export function creaCoda() {
  let coda = Promise.resolve();
  return (fn) => {
    const p = coda.then(fn);
    coda = p.catch(() => {});
    return p;
  };
}

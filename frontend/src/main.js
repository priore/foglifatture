import { createApp } from 'vue'
import './style.css'
import App from './App.vue'
import { router } from './router'
import { installaFormatoImporti } from './composables/useFormatoImporti.js'
import { registro } from './registroEstensioni.js'
import { avvisa, richiesta } from './composables/useConferma.js'
import { installaScartoDoppioClic } from './composables/useDoppioClic.js'

// Moduli opzionali: se la cartella `estensioni/` manca, il glob è vuoto.
import.meta.glob('./estensioni/*.{js,css}', { eager: true })

installaFormatoImporti()
installaScartoDoppioClic()

// La shell si sceglie una sola volta all'avvio: un'estensione può registrarne una sua ({ componente, router }).
// Errori non intercettati: registrati in console e segnalati con un avviso generico (mai sopra un altro popup).
let segnalando = false;
function segnalaErrore(err) {
  if (!err || err.name === 'AbortError' || segnalando) return;
  segnalando = true;
  console.error(err);
  if (!richiesta.value) avvisa('Qualcosa non ha funzionato. Se il problema si ripete, riavvia l\'app.', { titolo: 'Errore imprevisto' }).finally(() => { segnalando = false; });
  else segnalando = false;
}
const app = createApp(registro.shell?.componente || App);
app.config.errorHandler = segnalaErrore;
window.addEventListener('unhandledrejection', (e) => segnalaErrore(e.reason));
// «ResizeObserver loop…» è una notifica innocua del browser, non un errore dell'app.
window.addEventListener('error', (e) => { if (!/ResizeObserver/.test(e.message)) segnalaErrore(e.error ?? e.message); });
app.use(registro.shell?.router || router).mount('#app')

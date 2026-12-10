<script setup>
// Ricerca globale a popup (⌘K / Ctrl+K): pagine, impostazioni, clienti e fatture. Frecce per scorrere, Invio per aprire, Esc per chiudere.
import { ref, computed, watch, nextTick, onMounted, onBeforeUnmount } from 'vue';
import { useRouter } from 'vue-router';
import { api } from '../../services/api.js';
import { PASSI_IMPOSTAZIONI } from '../../wizardImpostazioniPassi.js';
import { soloFatture } from '../../composables/useClienteAttivo.js';
import { POPUP } from '../../composables/useScorciatoie.js';
import { ricercaAperta, apriRicerca, chiudiRicerca, costruisciVoci, filtraVoci, eMac } from '../../composables/useRicerca.js';

const router = useRouter();
const testo = ref('');
const voci = ref([]);
const errore = ref('');
const attiva = ref(0);
const input = ref(null);
const lista = ref(null);
const chiudi = ref(null);
let chiamata = 0; // ignora le risposte di una apertura precedente
let apertoDa = null;

const risultati = computed(() => filtraVoci(voci.value, testo.value));
watch([testo, ricercaAperta], () => { attiva.value = 0; });
// Le voci arrivano dopo l'apertura: la selezione non deve restare oltre la fine della lista.
watch(risultati, (r) => { if (attiva.value >= r.length) attiva.value = 0; });

const caricando = ref(false);
const statiche = () => ({ passi: PASSI_IMPOSTAZIONI.value, soloFatture: soloFatture.value });
async function carica() {
  const mia = ++chiamata;
  errore.value = '';
  // Pagine e passi di Impostazioni non dipendono dalla rete: subito cercabili. Clienti e fatture si aggiungono all'arrivo.
  voci.value = costruisciVoci(statiche());
  caricando.value = true;
  const [config, documenti] = await Promise.all([api.getConfig().catch(() => null), api.elencoDocumenti().catch(() => null)]);
  if (mia !== chiamata) return;
  caricando.value = false;
  if (!config && !documenti) errore.value = 'Clienti e fatture non disponibili: la ricerca copre pagine e impostazioni.';
  else if (!config) errore.value = 'Clienti non disponibili: la ricerca non comprende né clienti né fatture.';
  else if (!documenti) errore.value = 'Fatture non disponibili.';
  voci.value = costruisciVoci({ ...statiche(), clienti: config?.clienti ?? [], documenti: documenti ?? [] });
}
watch(ricercaAperta, async (aperta) => {
  if (!aperta) { apertoDa?.focus?.(); apertoDa = null; return; }
  apertoDa = document.activeElement;
  testo.value = '';
  voci.value = costruisciVoci(statiche());
  await nextTick();
  input.value?.focus();
  await carica();
});
// La voce attiva resta sempre visibile durante lo scorrimento con le frecce.
watch(attiva, async () => { await nextTick(); lista.value?.querySelector('.selezionata')?.scrollIntoView({ block: 'nearest' }); });

function vai(voce) {
  if (!voce) return;
  chiudiRicerca();
  router.push(voce.a);
}
// Un altro popup già aperto (termini d'uso, conferme, liste) ha la precedenza: la ricerca non si apre sopra.
const altroPopupAperto = () => [...document.querySelectorAll(POPUP)].some((n) => !n.closest('.ricerca-globale') && !n.querySelector('.ricerca-globale'));
// ⌘K su Mac, Ctrl+K altrove: su Mac Ctrl+K è «cancella fino a fine riga» nei campi di testo.
const eScorciatoia = (e) => (eMac ? e.metaKey && !e.ctrlKey : e.ctrlKey && !e.metaKey) && !e.altKey && !e.shiftKey && e.key.toLowerCase() === 'k';
function alTasto(e) {
  if (e.isComposing) return;
  if (eScorciatoia(e)) {
    e.preventDefault();
    if (ricercaAperta.value) chiudiRicerca();
    else if (!altroPopupAperto()) apriRicerca();
    return;
  }
  if (!ricercaAperta.value) return;
  // A ricerca aperta i tasti sono suoi: gli altri ascoltatori globali della pagina non li ricevono.
  if (e.key === 'Escape') { e.stopImmediatePropagation(); chiudiRicerca(); }
  else if (e.key === 'ArrowDown') { e.preventDefault(); e.stopImmediatePropagation(); attiva.value = Math.max(0, Math.min(attiva.value + 1, risultati.value.length - 1)); }
  else if (e.key === 'ArrowUp') { e.preventDefault(); e.stopImmediatePropagation(); attiva.value = Math.max(attiva.value - 1, 0); }
  else if (e.key === 'Enter' && e.target === input.value) { e.preventDefault(); e.stopImmediatePropagation(); vai(risultati.value[attiva.value]); }
  else if (e.key === 'Tab') {
    // Focus intrappolato nella finestra: Tab alterna tra il campo e «Chiudi».
    const elementi = [input.value, chiudi.value].filter(Boolean);
    const i = elementi.indexOf(document.activeElement);
    e.preventDefault();
    e.stopImmediatePropagation();
    elementi[(i + (e.shiftKey ? elementi.length - 1 : 1)) % elementi.length]?.focus();
  }
}
onMounted(() => window.addEventListener('keydown', alTasto, true));
onBeforeUnmount(() => window.removeEventListener('keydown', alTasto, true));
</script>

<template>
  <Teleport to="body">
    <div v-if="ricercaAperta" class="cal-overlay" @click.self="chiudiRicerca">
      <div class="cal-box lista-box ricerca-globale" role="dialog" aria-modal="true" aria-label="Cerca">
        <h2 class="cal-titolo">Cerca</h2>
        <p class="cal-descrizione">Pagine, impostazioni, clienti e fatture (per numero o cliente).</p>
        <input ref="input" v-model="testo" type="search" class="lista-ricerca" placeholder="Cerca…" aria-label="Cerca nell'app" autocomplete="off" aria-controls="ricerca-risultati" :aria-activedescendant="risultati.length ? `ricerca-voce-${attiva}` : undefined">
        <p v-if="errore" class="nota-errore">{{ errore }}</p>
        <ul id="ricerca-risultati" ref="lista" class="lista-voci" role="listbox" aria-label="Risultati">
          <template v-for="(v, i) in risultati" :key="`${v.gruppo}-${i}`">
            <li v-if="i === 0 || risultati[i - 1].gruppo !== v.gruppo" class="lista-gruppo" role="presentation">{{ v.gruppo }}</li>
            <li role="presentation">
              <button :id="`ricerca-voce-${i}`" type="button" tabindex="-1" role="option" class="lista-voce" :class="{ selezionata: i === attiva }" :aria-selected="i === attiva" @click="vai(v)" @mousemove="attiva = i">{{ v.etichetta }}</button>
            </li>
          </template>
          <li v-if="caricando && !risultati.length" class="lista-gruppo" role="presentation">Caricamento…</li>
          <li v-else-if="!risultati.length" class="lista-gruppo" role="presentation">Nessun risultato.</li>
        </ul>
        <div class="modal-actions"><button ref="chiudi" type="button" class="btn btn-warn" @click="chiudiRicerca">Chiudi</button></div>
      </div>
    </div>
  </Teleport>
</template>

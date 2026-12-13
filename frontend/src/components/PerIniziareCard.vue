<script setup>
// Card «Per iniziare»: checklist di avvio che si spunta da sola leggendo configurazione e fatture.
// Sparisce quando tutto è fatto, oppure con «Nascondi» (scelta ricordata in questo browser).
import { ref, computed, onMounted, watch } from 'vue';
import { api } from '../services/api.js';
import { capacita } from '../composables/useCapacita.js';
import { passiDaChiedere, cardVisibile } from '../composables/passiPerIniziare.js';
import { perIniziareVersione } from '../composables/aggiornaPerIniziare.js';

const CHIAVE_NASCOSTO = 'perIniziareNascosto';
// Dove lo storage non è accessibile (modalità privata, WebView ristretta) la scelta resta solo in memoria.
const leggiNascosto = () => { try { return localStorage.getItem(CHIAVE_NASCOSTO) === '1'; } catch { return false; } };
const nascosto = ref(leggiNascosto());
const dati = ref(null);
const errore = ref('');

const inCaricamento = ref(false);
async function carica() {
  if (inCaricamento.value) return; // un doppio clic su «Riprova» non lancia richieste concorrenti
  inCaricamento.value = true;
  try { dati.value = await api.perIniziare(); errore.value = ''; } catch (err) { errore.value = err?.message || 'errore sconosciuto'; } finally { inCaricamento.value = false; }
}
onMounted(() => { if (!nascosto.value) carica(); });
watch(perIniziareVersione, () => { if (!nascosto.value) carica(); });

// Dove il dispositivo non ha il backup automatico il passo non esiste in Impostazioni: non si chiede.
const passi = computed(() => passiDaChiedere(dati.value?.passi, capacita));
const completati = computed(() => passi.value.filter((p) => p.fatto).length);
const visibile = computed(() => cardVisibile({ nascosto: nascosto.value, errore: errore.value, passi: passi.value }));

function nascondi() {
  try { localStorage.setItem(CHIAVE_NASCOSTO, '1'); } catch { /* resta solo in memoria */ }
  nascosto.value = true;
}
</script>

<template>
  <div v-if="visibile" class="card per-iniziare">
    <div class="card-head">
      <span class="card-head-titolo"><h2>Per iniziare</h2></span>
      <span v-if="passi.length" class="badge-mono">{{ completati }} di {{ passi.length }}</span>
    </div>
    <div class="card-body">
      <div v-if="errore" class="per-iniziare-riga">
        <span class="note-legal per-iniziare-testo">Non riesco a controllare i passi di avvio: {{ errore }}</span>
        <button type="button" class="btn btn-ok btn-riga" :disabled="inCaricamento" @click="carica">Riprova</button>
      </div>
      <ul v-if="passi.length" class="per-iniziare-lista">
        <li v-for="p in passi" :key="p.id" class="per-iniziare-riga" :class="{ fatto: p.fatto }" :aria-label="`${p.titolo}: ${p.fatto ? 'fatto' : 'da fare'}`">
          <span class="per-iniziare-segno" aria-hidden="true">{{ p.fatto ? '✓' : '○' }}</span>
          <span class="per-iniziare-testo">
            <span class="per-iniziare-titolo">{{ p.titolo }}</span>
            <span class="riga-descrizione">{{ p.descrizione }}</span>
          </span>
          <span class="per-iniziare-azioni">
            <router-link v-if="p.alternativa" :to="p.alternativa.percorso" class="btn btn-blue btn-riga">{{ p.alternativa.azione }}</router-link>
            <router-link v-if="!p.fatto" :to="p.percorso" class="btn btn-ok btn-riga" :aria-label="`${p.azione}: ${p.titolo}`">{{ p.azione }}</router-link>
            <button v-else type="button" class="btn btn-ok btn-riga" disabled :aria-label="`${p.azione}: ${p.titolo} (già fatto)`">Fatto</button>
          </span>
        </li>
      </ul>
      <div class="per-iniziare-piede">
        <button type="button" class="btn btn-blue btn-riga" @click="nascondi">Nascondi</button>
      </div>
    </div>
  </div>
</template>

<style scoped>
.per-iniziare .card-head { display: flex; justify-content: space-between; align-items: center; }
.per-iniziare-lista { list-style: none; margin: 0; padding: 0; display: flex; flex-direction: column; gap: var(--gap-sm); }
.per-iniziare-riga { display: flex; flex-wrap: wrap; align-items: center; gap: var(--gap-sm); }
.per-iniziare-segno { width: 1.5em; text-align: center; color: var(--muted); }
.per-iniziare-riga.fatto .per-iniziare-segno { color: var(--ok); }
.per-iniziare-riga.fatto .per-iniziare-titolo { color: var(--muted); }
.per-iniziare-testo { flex: 1 1 var(--larghezza-testo-passo); display: flex; flex-direction: column; } /* in stretto i pulsanti vanno a capo */
.per-iniziare-titolo { font-weight: 600; }
.per-iniziare-azioni { display: flex; gap: var(--gap-sm); margin-left: auto; }
.per-iniziare-piede { display: flex; justify-content: flex-end; margin-top: var(--gap-md); }
</style>

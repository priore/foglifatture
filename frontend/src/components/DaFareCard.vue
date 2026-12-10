<script setup>
// Card «Da fare»: le azioni in sospeso raccolte dai dati esistenti, ognuna con un solo pulsante che porta all'azione.
// Le voci dello stesso tipo sono raggruppate («3 mesi da fatturare») e si aprono a richiesta.
import { ref, onMounted } from 'vue';
import { daFare, daFareCaricato, daFareErrore, caricaDaFare } from '../composables/useDaFare.js';
import { formattaEuro } from '../composables/useFormati.js';

const aperti = ref(new Set());
onMounted(() => caricaDaFare({ forza: true })); // la dashboard mostra sempre dati appena letti

const data = (iso) => iso.split('-').reverse().join('/');
const mese = (v) => `${String(v.mese).padStart(2, '0')}/${v.anno}`;
const ETICHETTE = {
  'mesi-da-fatturare': (v) => `${v.cliente} · ${mese(v)}`,
  'fatture-da-inviare': (v) => `Fattura n. ${v.numero} · ${v.cliente}`,
  'fatture-da-risolvere': (v) => `${v.cliente} · ${mese(v)} · ${v.stato}`,
  'fatture-scadute': (v) => `Fattura n. ${v.numero} · ${v.cliente} · ${formattaEuro(v.residuo)} scaduta il ${data(v.scadenza)}`,
  'f24-in-scadenza': (v) => `${v.tipo} · ${v.scaduto ? 'scaduto il' : 'entro il'} ${data(v.scadenza)}`,
  'backup-fallito': (v) => v.errore || 'Controlla la cartella di destinazione',
};
const etichetta = (g, v) => ETICHETTE[g.tipo]?.(v) ?? '';
const alterna = (tipo) => { const s = new Set(aperti.value); s.has(tipo) ? s.delete(tipo) : s.add(tipo); aperti.value = s; };
const titolo = (g) => (g.voci.length > 1 ? `${g.voci.length} · ${g.titolo}` : g.titolo);
</script>

<template>
  <div class="card-body da-fare">
    <div v-if="daFareErrore" class="da-fare-riga">
      <span class="note-legal">Non riesco a controllare cosa c'è da fare: {{ daFareErrore }}</span>
      <button type="button" class="btn btn-ok btn-riga" @click="caricaDaFare({ forza: true })">Riprova</button>
    </div>
    <p v-if="!daFareCaricato && !daFareErrore" class="note-legal">Controllo…</p>
    <p v-else-if="daFareCaricato && !daFare.gruppi.length && !daFareErrore" class="note-legal">Tutto in ordine: non c'è nulla da fare adesso.</p>
    <ul v-if="daFareCaricato && daFare.gruppi.length" class="da-fare-lista">
      <li v-for="g in daFare.gruppi" :key="g.tipo">
        <div class="da-fare-riga">
          <span class="da-fare-testo">
            <span class="da-fare-titolo">{{ titolo(g) }}</span>
            <span v-if="g.voci.length === 1" class="riga-descrizione">{{ etichetta(g, g.voci[0]) }}</span>
          </span>
          <router-link v-if="g.voci.length === 1" :to="g.voci[0].percorso" class="btn btn-ok btn-riga" :aria-label="`${g.azione}: ${etichetta(g, g.voci[0])}`">{{ g.azione }}</router-link>
          <button v-else type="button" class="btn btn-ok btn-riga" :aria-label="`${aperti.has(g.tipo) ? 'Nascondi' : 'Mostra'}: ${g.titolo}`" :aria-expanded="aperti.has(g.tipo)" @click="alterna(g.tipo)">{{ aperti.has(g.tipo) ? 'Nascondi' : 'Mostra' }}</button>
        </div>
        <ul v-if="g.voci.length > 1 && aperti.has(g.tipo)" class="da-fare-voci">
          <li v-for="(v, i) in g.voci" :key="i" class="da-fare-riga">
            <span class="riga-descrizione">{{ etichetta(g, v) }}</span>
            <router-link :to="v.percorso" class="btn btn-ok btn-riga" :aria-label="`${g.azione}: ${etichetta(g, v)}`">{{ g.azione }}</router-link>
          </li>
        </ul>
      </li>
    </ul>
  </div>
</template>

<style scoped>
.da-fare-lista, .da-fare-voci { list-style: none; margin: 0; padding: 0; display: flex; flex-direction: column; gap: var(--gap-sm); }
.da-fare-voci { margin-top: var(--gap-sm); padding-left: var(--gap-md); }
.da-fare-riga { display: flex; align-items: center; justify-content: space-between; gap: var(--gap-sm); }
.da-fare-testo { display: flex; flex-direction: column; min-width: 0; }
.da-fare-titolo { font-weight: 600; }
</style>

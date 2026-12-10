<script setup>
// Stato di una pagina senza contenuto: caricamento, errore con «Riprova» oppure vuoto con un'azione.
// Mai una pagina bianca: lo usano le viste che dipendono da dati caricati dal server.
defineProps({
  errore: { type: String, default: '' },
  // Stato vuoto: testo e azione opzionale (link a una pagina).
  vuoto: { type: String, default: '' },
  azione: { type: String, default: '' },
  verso: { type: String, default: '' },
});
defineEmits(['riprova']);
</script>

<template>
  <div class="card stato-pagina">
    <div class="card-body">
      <template v-if="errore">
        <p class="note-legal">Non riesco a caricare i dati: {{ errore }}</p>
        <button type="button" class="btn btn-ok" @click="$emit('riprova')">Riprova</button>
      </template>
      <template v-else-if="vuoto">
        <p class="note-legal">{{ vuoto }}</p>
        <router-link v-if="azione && verso" :to="verso" class="btn btn-ok">{{ azione }}</router-link>
      </template>
      <p v-else class="note-legal">Caricamento…</p>
    </div>
  </div>
</template>

<style scoped>
.stato-pagina .card-body { display: flex; flex-direction: column; align-items: flex-start; gap: var(--gap-sm); }
</style>

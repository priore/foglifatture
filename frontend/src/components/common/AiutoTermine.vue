<script setup>
// Aiuto «?» per un termine tecnico: si apre al passaggio del mouse, alla tastiera o al tocco. Il testo viene dal glossario condiviso.
import { ref, computed, useId, watch, nextTick, onBeforeUnmount } from 'vue';
import { GLOSSARIO } from '../../glossario.js';
const props = defineProps({ termine: { type: String, required: true } });
const voce = computed(() => GLOSSARIO[props.termine]);
const aperto = ref(false);
const idTesto = useId();
const radice = ref(null);
const riquadro = ref(null);
// Su tocco il focus non è garantito (WebKit): chiude anche un tocco fuori o Esc ovunque.
function fuori(e) { if (!radice.value?.contains(e.target)) aperto.value = false; }
function esc(e) { if (e.key === 'Escape') aperto.value = false; }
// Con il popover nativo il riquadro sta sopra a tutto, con posizione fissa calcolata dal pulsante: non lo tagliano le
// tabelle scorrevoli né i popup. Dove manca (WebView più vecchie) resta il riquadro assoluto sotto il pulsante.
const nativo = typeof HTMLElement.prototype.showPopover === 'function';
const MARGINE = 8;
function posiziona() {
  const box = riquadro.value;
  if (!box || !aperto.value) return; // smontato o richiuso nel frattempo
  const { clientWidth, clientHeight } = document.documentElement;
  if (!nativo) {
    box.style.left = '';
    const r = box.getBoundingClientRect();
    const sfora = Math.min(r.right - clientWidth + MARGINE, r.left - MARGINE);
    if (sfora > 0) box.style.left = `${-sfora}px`;
    return;
  }
  const p = radice.value.firstElementChild.getBoundingClientRect();
  box.style.left = `${Math.max(MARGINE, Math.min(p.left, clientWidth - box.offsetWidth - MARGINE))}px`;
  // Sotto il pulsante; se in basso non ci sta, sopra.
  const sotto = p.bottom + MARGINE;
  const sopra = p.top - MARGINE - box.offsetHeight;
  box.style.top = `${sotto + box.offsetHeight > clientHeight && sopra >= 0 ? sopra : sotto}px`;
}
function ascolta(v) {
  const f = v ? 'addEventListener' : 'removeEventListener';
  document[f]('pointerdown', fuori);
  document[f]('keydown', esc);
  window[f]('scroll', posiziona, true);
  window[f]('resize', posiziona);
}
watch(aperto, async (v) => {
  ascolta(v);
  if (nativo) riquadro.value?.togglePopover(v);
  if (!v) return;
  if (!nativo) await nextTick();
  posiziona();
});
onBeforeUnmount(() => ascolta(false));
</script>

<template>
  <span v-if="voce" ref="radice" class="aiuto-termine" @mouseenter="aperto = true" @mouseleave="aperto = false">
    <button type="button" class="aiuto-termine-pulsante" :aria-label="`Che cos'è: ${voce.tecnico}`" :aria-expanded="aperto" :aria-describedby="idTesto" @click.stop.prevent="aperto = true" @focus="aperto = true" @blur="aperto = false">?</button>
    <span v-show="nativo || aperto" ref="riquadro" :popover="nativo ? 'manual' : null" :id="idTesto" role="tooltip" class="aiuto-termine-testo"><strong>{{ voce.tecnico }}</strong> — {{ voce.testo }}</span>
  </span>
</template>

<style scoped>
.aiuto-termine { position: relative; display: inline-block; margin-left: var(--gap-sm); }
.aiuto-termine-pulsante { display: inline-flex; align-items: center; justify-content: center; width: var(--icona-aiuto); height: var(--icona-aiuto); padding: 0; background: none; border: var(--bordo-sottile) solid var(--line); border-radius: var(--radius-circle); color: var(--muted); font: inherit; font-size: var(--font-size-xs); font-weight: 700; cursor: pointer; }
.aiuto-termine-testo[popover] { position: fixed; inset: auto; margin: 0; overflow: visible; text-align: left; letter-spacing: normal; line-height: normal; }
.aiuto-termine-testo { position: absolute; z-index: 20; left: 0; top: 100%; margin-top: var(--gap-sm); width: max-content; max-width: 18rem; padding: var(--gap-sm) var(--gap-md); background: var(--card); border: var(--bordo-sottile) solid var(--line); border-radius: var(--radius-md); font-size: var(--font-size-sm); font-weight: 400; text-transform: none; color: var(--ink); white-space: normal; }
</style>

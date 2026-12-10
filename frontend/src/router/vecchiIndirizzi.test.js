import { test, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import { createRouter, createMemoryHistory } from 'vue-router';
import { installaVecchiIndirizzi } from './vecchiIndirizzi.js';
import { pannelloAiAperto, chiudiPannelloAi } from '../composables/usePannelloAi.js';

const crea = () => {
  const routes = ['/', '/dashboard', '/impostazioni', '/clienti', '/bitcoin', '/versamenti-f24'].map((path) => ({ path, component: {} }));
  const router = createRouter({ history: createMemoryHistory(), routes });
  installaVecchiIndirizzi(router);
  return router;
};
beforeEach(chiudiPannelloAi);

test('?tab=regole porta a Impostazioni, passo Regole fiscali', async () => {
  const router = crea();
  await router.push('/dashboard?tab=regole');
  assert.equal(router.currentRoute.value.path, '/impostazioni');
  assert.equal(router.currentRoute.value.query.passo, 'Regole fiscali');
  assert.equal(pannelloAiAperto.value, false);
});

test('?tab=ai resta in dashboard senza tab, conserva il resto e apre il pannello, anche se si è già lì', async () => {
  const router = crea();
  await router.push('/dashboard?tab=ai&da=1');
  assert.equal(router.currentRoute.value.fullPath, '/dashboard?da=1');
  assert.equal(pannelloAiAperto.value, true);
  chiudiPannelloAi();
  await router.replace('/dashboard?tab=ai&da=1');
  assert.equal(pannelloAiAperto.value, true);
});

test('?tab=bitcoin e ?tab=f24 portano alle pagine dedicate, conservando il resto', async () => {
  const router = crea();
  await router.push('/dashboard?tab=bitcoin&da=1');
  assert.equal(router.currentRoute.value.fullPath, '/bitcoin?da=1');
  await router.push('/dashboard?tab=f24');
  assert.equal(router.currentRoute.value.fullPath, '/versamenti-f24');
  await router.push('/dashboard?tab=toString');
  assert.equal(router.currentRoute.value.path, '/dashboard');
  assert.equal(pannelloAiAperto.value, false);
});

test('un\'altra guardia che devia lascia il pannello chiuso', async () => {
  const router = crea();
  router.beforeEach((to) => (to.path === '/dashboard' && !to.query.tab ? '/clienti' : true));
  await router.push('/dashboard?tab=ai');
  assert.equal(router.currentRoute.value.path, '/clienti');
  assert.equal(pannelloAiAperto.value, false);
});

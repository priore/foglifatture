// Separato da index.js (che importa le viste .vue) così si prova con node --test.
import { isNavigationFailure, NavigationFailureType } from 'vue-router';
import { apriPannelloAi } from '../composables/usePannelloAi.js';

// Le vecchie tab della dashboard «Bitcoin», «F24», «Regole fiscali» e «AI» hanno una nuova sede: i vecchi indirizzi restano validi.
// Il pannello AI si apre solo se la navigazione arriva proprio alla destinazione attesa (o è già lì): un reindirizzamento
// di un'altra guardia, o una navigazione annullata, lo lasciano chiuso.
const PAGINE = { bitcoin: '/bitcoin', f24: '/versamenti-f24' };

export function installaVecchiIndirizzi(router) {
  let aiAttesa = null;
  router.beforeEach((to) => {
    // Il redirect dello stesso link riparte da qui con la destinazione attesa: ogni altra destinazione annulla l'attesa.
    if (aiAttesa && to.fullPath !== aiAttesa) aiAttesa = null;
    if (to.path !== '/dashboard') return true;
    if (to.query.tab === 'regole') return { path: '/impostazioni', query: { passo: 'Regole fiscali' }, replace: true };
    if (Object.hasOwn(PAGINE, to.query.tab)) {
      const { tab, ...resto } = to.query;
      return { path: PAGINE[tab], query: resto, replace: true };
    }
    if (to.query.tab === 'ai') {
      const { tab, ...resto } = to.query;
      const destinazione = { path: '/dashboard', query: resto };
      aiAttesa = router.resolve(destinazione).fullPath;
      return { ...destinazione, replace: true };
    }
    return true;
  });
  router.afterEach((to, from, errore) => {
    const arrivato = !errore || isNavigationFailure(errore, NavigationFailureType.duplicated);
    if (aiAttesa && to.fullPath === aiAttesa && arrivato) apriPannelloAi();
    aiAttesa = null;
  });
}

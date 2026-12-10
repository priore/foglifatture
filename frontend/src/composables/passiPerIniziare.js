// Regole della card «Per iniziare» che non dipendono da Vue: quali passi chiedere su questo dispositivo e quando la card si vede.
// Il passo «backup» non esiste in Impostazioni dove il dispositivo non ha il backup automatico: non si chiede.
export const passiDaChiedere = (passi = [], capacita = {}) => passi.filter((p) => p.id !== 'backup' || capacita.backupAutomatico);

export const cardVisibile = ({ nascosto, errore, passi }) => !nascosto && (errore !== '' || (passi.length > 0 && passi.some((p) => !p.fatto)));

import { Router } from 'express';
import { readFile } from 'node:fs/promises';
import { getConfig } from '../services/configService.js';
import { provaConnessionePec, uniscoPecProva, inviaPecProvaSdi, leggiRisposteProvaSdi } from '../services/pecProvaService.js';

export const pecRoutes = Router();

// Letto alla prima richiesta (non a livello di modulo): il core embedded è un bundle senza top-level await.
let gestori = null;

function pecCompleta(pec) {
  return pec.smtpHost && pec.imapHost && pec.casellaMittente && pec.passwordMittente;
}

pecRoutes.get('/gestori', async (req, res) => {
  gestori ??= JSON.parse(await readFile(new URL('../data/gestoriPec.json', import.meta.url), 'utf-8'));
  res.json(gestori);
});

// Prova con i valori del modulo (se presenti) sopra la configurazione salvata: non serve salvare prima.
// Una password non inviata resta quella salvata (può vivere nel Keychain).
pecRoutes.post('/prova', async (req, res) => {
  const { pec, errore } = uniscoPecProva((await getConfig()).pec, req.body?.pec);
  if (errore) return res.status(400).json({ errore });
  if (!pecCompleta(pec)) return res.status(400).json({ errore: 'Configurazione PEC incompleta: inserisci server, casella e password.' });
  res.json(await provaConnessionePec(pec));
});

pecRoutes.post('/prova-sdi', async (req, res) => {
  if (req.body?.conferma !== true) return res.status(400).json({ errore: 'Conferma esplicita richiesta.' });
  const { pec } = await getConfig();
  if (!pecCompleta(pec)) return res.status(400).json({ errore: 'Configurazione PEC incompleta.' });
  res.json(await inviaPecProvaSdi(pec));
});

pecRoutes.get('/prova-sdi/risposte', async (req, res) => {
  const { dal } = req.query;
  if (!dal || Number.isNaN(Date.parse(dal))) return res.status(400).json({ errore: 'Parametro dal non valido.' });
  const { pec } = await getConfig();
  if (!pecCompleta(pec)) return res.status(400).json({ errore: 'Configurazione PEC incompleta.' });
  res.json(await leggiRisposteProvaSdi(pec, dal));
});

// Stima delle scadenze F24 (imposta sostitutiva + INPS gestione separata) per l'anno fiscale N.
// Funzioni pure: nessuna lettura da disco, tutti gli input arrivano dal chiamante (step 5 F24_STEP3).
import { scadenzeBaseAnno, primoGiornoLavorativo, oggiRoma } from './scadenzeFiscaliService.js';
import { impostaCassaAnno, roundEuro, accontoNonDovuto, accontoInpsAnnoSuccessivo, aliquotaImposta, ricaviAnnoCassa, calcolaAccantonamento, pianoCassaAccantonamento } from './forfettarioService.js';
import { listVersamenti, accontiImpostaVersati, accontiInpsAnno, accontiIvcaVersati } from './versamentiF24Service.js';
import { riepilogoAnnuale, calcolaIvca, costruisciLotti } from './lottiBtcService.js';
import { tutteLeFattureRisolte } from './forfettarioService.js';
import { arricchisciStatoPagamento } from './invoiceService.js';
import { regoleAnno, leggiPacchettoVersionato } from './regoleFiscaliService.js';

// A10: importo minimo per riga F24 (Istr. Redditi PF 2026 fasc. 1 §7).
const F24_MIN_RIGA = 1.03;

// Acconto in unica soluzione (a novembre) se la prima rata non supera la soglia (DPR 435/2001 art. 17 c. 3).
// Con ripartizione 50/50 equivale a un acconto totale fino a 206 €.
export const primaRataDaUnire = (accontoTotale, percentualePrima, soglia) => Number((accontoTotale * percentualePrima / 100).toFixed(2)) <= soglia;

// Giorni commerciali tra due Date (mesi di 30 gg, convenzione 30/360).
// DM 21/5/2009 art. 5.
function giorniCommerciali(da, a) {
  const d1 = da instanceof Date ? da : new Date(da);
  const d2 = a instanceof Date ? a : new Date(a);
  return (d2.getFullYear() - d1.getFullYear()) * 360
    + (d2.getMonth() - d1.getMonth()) * 30
    + (d2.getDate() - d1.getDate());
}

// Valore delle regole se è un numero nell'intervallo sensato, altrimenti la costante di legge: un pacchetto salvato
// con un valore errato o mancante non deve cambiare gli importi.
const valoreRegola = (v, min, max, riserva) => (typeof v === 'number' && v >= min && v <= max ? v : riserva);

// Percentuale interessi per la rata `i` (1-based). `rate` = sezione `rate` delle regole fiscali.
// P2 = round2(4 × gg_comm(base, nominale rata 2) / 360); Pk = P2 + (k-2) × 0.33.
// DM 21/5/2009 art. 5 + tabella AdE: 30/6 → 0.18%, 0.51%, 0.84%, 1.17%, 1.50%, 1.83%.
function percentualeInteressi(i, dataBase, rate) {
  if (i <= 1) return 0;
  const tasso = valoreRegola(rate?.tassoInteresseSecondaRata, 0.01, 20, 4);
  const incremento = valoreRegola(rate?.incrementoRateSuccessive, 0.01, 2, 0.33);
  const giorniBase = valoreRegola(rate?.giorniBase, 360, 366, 360);
  // Data nominale rata 2 = 16 del mese successivo alla data base.
  const base = typeof dataBase === 'string' ? new Date(dataBase) : new Date(dataBase);
  const r2 = new Date(Date.UTC(base.getUTCFullYear(), base.getUTCMonth() + 1, 16));
  const p2 = Number((tasso * giorniCommerciali(base, r2) / giorniBase).toFixed(2));
  return Number((p2 + (i - 2) * incremento).toFixed(2));
}

// A4: maggiorazione 0,40% — Erario: importo riga += maggiorazione; INPS: riga DPPI separata.
// Circ. INPS 62/2026 §3-4; Istr. Redditi PF 2026 fasc. 1 §7.
// `maggiorazionePct` in punti percentuali (es. 0.40). `causaleInteressiInps` = 'DPPI'.
export function applicaMaggiorazioneRighe(righe, maggiorazionePct, causaleInteressiInps = 'DPPI') {
  const nuove = [];
  let totaleMaggiorazioneInps = 0;
  let annoRifInps = null;
  for (const r of righe) {
    if (r.sezione === 'erario') {
      const maggiorazione = Number((r.importo * maggiorazionePct / 100).toFixed(2));
      nuove.push({ ...r, importo: Number((r.importo + maggiorazione).toFixed(2)), maggiorazione });
    } else {
      nuove.push(r);
      const maggiorazione = Number((r.importo * maggiorazionePct / 100).toFixed(2));
      totaleMaggiorazioneInps = Number((totaleMaggiorazioneInps + maggiorazione).toFixed(2));
      annoRifInps = r.annoRiferimento;
    }
  }
  if (totaleMaggiorazioneInps >= 1.03) {
    nuove.push({
      sezione: 'inps',
      codice: causaleInteressiInps,
      annoRiferimento: annoRifInps,
      importo: totaleMaggiorazioneInps,
      descrizione: 'Maggiorazione differimento INPS (0,40%)',
      maggiorazione: true,
    });
  }
  return nuove;
}

// Rateizza una scadenza F24 in `n` rate mensili a partire da `dataBase`.
// Input: scadenza dal piano (con campo `.righe`), regole anno, config forfettario.
// Output: array di scadenze con righe splittate, causali INPS aggiornate (PXXR/P10R),
//         interessi erario su 1668, interessi INPS su DPPI (pre-req A3 / A9).
// Limite: ultima rata ≤ 16 dicembre dell'anno di pagamento (A9).
// `rateizzaScadenza` riceve le righe PRIMA della maggiorazione (righeGiugno, non righeMagg).
// Le date nominali usano UTC per evitare il timezone bug (advisor fix 3).
// Il pagamento passa per primoGiornoLavorativo; gli interessi si calcolano sulle date nominali (A9).
export function rateizzaScadenza(scadenza, n, regole, config) {
  if (n <= 1) return [scadenza];

  const codiciErario = regole.codiciTributo ?? {};
  const causaliInps = regole.causaliInps ?? {};
  const altraCoperturaPrevidenziale = config?.forfettario?.altraCoperturaPrevidenziale ?? false;
  const causaleRateInps = altraCoperturaPrevidenziale
    ? (causaliInps.rateazioneRidotta ?? 'P10R')
    : (causaliInps.rateazioneOrdinaria ?? 'PXXR');
  const codiceInteressiErario = codiciErario.interessiRateazione ?? '1668';
  const causaleInteressiInps = causaliInps.interessi ?? 'DPPI';

  // Date nominali in UTC (rata 1 = data base, rata k = 16 del mese k-1 successivo).
  const baseStr = scadenza.data; // 'AAAA-MM-GG'
  const [ay, am, ad] = baseStr.split('-').map(Number);
  const baseUtc = new Date(Date.UTC(ay, am - 1, ad));

  const dateNominali = [baseStr];
  const datePagamento = [baseStr]; // rata 1: non serve spostamento (già giorno lavorativo)
  for (let i = 1; i < n; i++) {
    const d = new Date(Date.UTC(ay, am - 1 + i, 16));
    const nomStr = d.toISOString().slice(0, 10); // 'AAAA-MM-16'
    dateNominali.push(nomStr);
    const [ny, nm, nd] = nomStr.split('-').map(Number);
    datePagamento.push(primoGiornoLavorativo(ny, nm, nd));
  }

  // A9: tronca al 16 dicembre (confronto su stringhe, come maxRateConsentite).
  const limiteStr = `${ay}-12-16`;
  const nEffettivo = dateNominali.filter((d) => d <= limiteStr).length;

  const result = [];
  for (let i = 0; i < nEffettivo; i++) {
    // Format NNRR (es. prima di 3 rate = '0103'), come il modello F24.
    const label = String(i + 1).padStart(2, '0') + String(nEffettivo).padStart(2, '0');
    const pctInteressi = percentualeInteressi(i + 1, baseUtc, regole.rate);
    const righe = [];

    // Quota base: le prime nEffettivo-1 rate sono uguali, l'ultima prende il resto.
    for (const riga of scadenza.righe) {
      const quotaBase = Number((riga.importo / nEffettivo).toFixed(2));
      const isUltima = i === nEffettivo - 1;
      const sommaAltre = Number((quotaBase * (nEffettivo - 1)).toFixed(2));
      const quota = isUltima ? Number((riga.importo - sommaAltre).toFixed(2)) : quotaBase;

      if (riga.sezione === 'inps') {
        righe.push({ ...riga, codice: causaleRateInps, importo: quota, rateazione: label });
        if (pctInteressi > 0) {
          const interessi = Number((quota * pctInteressi / 100).toFixed(2));
          if (interessi >= F24_MIN_RIGA) {
            righe.push({
              sezione: 'inps',
              codice: causaleInteressiInps,
              annoRiferimento: riga.annoRiferimento,
              importo: interessi,
              descrizione: `Interessi rateazione INPS rata ${i + 1}/${nEffettivo}`,
              rateazione: label,
            });
          }
        }
      } else {
        righe.push({ ...riga, importo: quota, rateazione: label });
        if (pctInteressi > 0) {
          const interessi = Number((quota * pctInteressi / 100).toFixed(2));
          if (interessi >= F24_MIN_RIGA) {
            righe.push({
              sezione: 'erario',
              codice: codiceInteressiErario,
              annoRiferimento: riga.annoRiferimento,
              importo: interessi,
              descrizione: `Interessi rateazione erario rata ${i + 1}/${nEffettivo}`,
              rateazione: label,
            });
          }
        }
      }
    }

    const totale = Number(righe.reduce((t, r) => t + r.importo, 0).toFixed(2));
    result.push({ ...scadenza, data: datePagamento[i], dataNominale: dateNominali[i], righe, totale, totaleConMaggiorazione: totale });
  }

  return result;
}

// Numero massimo di rate consentite partendo da `dataBase` (ultima ≤ 16 dicembre stesso anno).
// A9: DM 21/5/2009 art. 5; Istr. Redditi PF 2026 fasc. 1 "Rateazione".
export function maxRateConsentite(dataBase) {
  const d = dataBase instanceof Date ? dataBase : new Date(dataBase);
  // Confronto solo su YYYY-MM-DD evita problemi di timezone (limite è sempre 16/12 dell'anno di partenza).
  const annoLimite = d.getFullYear();
  const limiteStr = `${annoLimite}-12-16`;
  let n = 1;
  while (true) {
    const prossima = new Date(d);
    prossima.setUTCMonth(d.getUTCMonth() + n);
    prossima.setUTCDate(16);
    if (prossima.toISOString().slice(0, 10) > limiteStr) break;
    n++;
  }
  return n;
}

const euro = (n) => `${n.toLocaleString('it-IT', { minimumFractionDigits: 2, maximumFractionDigits: 2 })} €`;

// Un credito esiste solo ad anno chiuso (principio di cassa) e con acconti registrati davvero.
// Anno aperto: imposta ancora parziale, nessun credito. Acconti stimati: avviso, mai un credito da compensare.
function aggiungiCreditoStimato({ crediti, avvisi, annoChiuso, registrati }, credito) {
  if (!annoChiuso) return;
  if (registrati) crediti.push(credito);
  else avvisi.push(`${credito.descrizione}: ${euro(credito.importo)} solo stimati, non utilizzabili. Registrare gli acconti versati in Elenco versamenti per calcolare il credito effettivo.`);
}

// Righe F24 cripto per l'anno fiscale `anno`:
// 1715 plusvalenze (solo saldo, nessun acconto: Circ. 30/E §3.2.1), 1727 saldo IVCA,
// 1728/1729 acconti IVCA anno+1 (40%/60% sull'IVCA di `anno`, regola IRPEF 🟡 domanda 7).
// `accontiVersati` null = nessun acconto registrato: si stima con l'IVCA dell'anno precedente.
export function righeCripto({ anno, plusvalenze, ivca, ivcaNm1, accontiVersati, codici, annoChiuso = true, regole }) {
  const saldo = [], novembre = [], crediti = [], avvisi = [];
  // Ris. AdE 10/E 2024: per 1727 e 1728 il campo rateazione è "0101" se in unica soluzione (rateizzaScadenza lo sovrascrive con NNRR).
  const riga = (codice, annoRiferimento, importo, descrizione, rateazione) => ({ sezione: 'erario', codice, annoRiferimento, importo, descrizione, ...(rateazione && { rateazione }) });
  if (plusvalenze?.applicabile && plusvalenze.imposta > 0) {
    if (plusvalenze.imposta >= F24_MIN_RIGA) saldo.push(riga(codici.plusvalenzeRegDichiarativo, anno, plusvalenze.imposta, `Imposta sostitutiva plusvalenze cripto ${anno}`));
    else avvisi.push(`Imposta plusvalenze cripto ${anno} (${plusvalenze.imposta} €) sotto la soglia minima di 1,03 €: riga F24 non dovuta.`);
  }
  if (!ivca) return { saldo, novembre, crediti, avvisi };
  if (ivca.mancaValoreMercato) avvisi.push(`Inserire il valore EUR/BTC al 31/12/${anno} per calcolare l'IVCA ${anno}.`);
  const stimaNm1 = ivcaNm1?.impostaDaVersare ?? 0;
  const accontiEffettivi = accontiVersati ?? (accontoNonDovuto(stimaNm1, regole) ? 0 : stimaNm1);
  if (accontiVersati == null && accontiEffettivi > 0) avvisi.push(`Acconti IVCA ${anno} non registrati con codice tributo: usata la stima dell'anno precedente.`);
  const saldoIvca = roundEuro(ivca.impostaDaVersare - accontiEffettivi);
  // A saldo si versa solo sopra 12 € (istr. Redditi PF, rigo RW8 colonna 5).
  if (saldoIvca > 12) saldo.push(riga(codici.ivcaSaldo, anno, saldoIvca, `Saldo IVCA ${anno}`, '0101'));
  else if (saldoIvca > 0) avvisi.push(`Saldo IVCA ${anno} (${saldoIvca} €) non superiore a 12 €: riga F24 non dovuta.`);
  // Senza il valore al 31/12 l'imposta risulta zero: l'eccedenza non è ancora un credito.
  else if (saldoIvca < 0 && !ivca.mancaValoreMercato) aggiungiCreditoStimato({ crediti, avvisi, annoChiuso, registrati: accontiVersati != null }, { sezione: 'erario', importo: Math.abs(saldoIvca), descrizione: `Saldo IVCA ${anno} a credito (acconti > imposta)` });
  const acconto = accontoNonDovuto(ivca.impostaDaVersare, regole) ? 0 : ivca.impostaDaVersare;
  const primo = primaRataDaUnire(acconto, 40, regole?.acconti?.sogliaUnicaSoluzione ?? 103) ? 0 : roundEuro(acconto * 0.40);
  const secondo = roundEuro(acconto - primo);
  if (primo >= F24_MIN_RIGA) saldo.push(riga(codici.ivcaAccontoI, anno + 1, primo, `I acconto IVCA ${anno + 1}`, '0101'));
  if (secondo >= F24_MIN_RIGA) novembre.push(riga(codici.ivcaAccontoII, anno + 1, secondo, `II acconto IVCA ${anno + 1}`));
  return { saldo, novembre, crediti, avvisi };
}

// Calcola il piano F24 per l'anno fiscale `anno`.
// Restituisce { annoFiscale, regole, scadenze, crediti, avvisi }.
export async function stimaVersamenti(config, anno) {
  const regole = await regoleAnno(anno);
  const tutteF = (await tutteLeFattureRisolte()).map(arricchisciStatoPagamento);
  const versamentiAnno = await listVersamenti(anno);
  const versamentiAnnoPrecedente = await listVersamenti(anno - 1);

  const annoPrecedente = anno - 1;
  const [datiN, datiNm1] = await Promise.all([
    impostaCassaAnno(anno, tutteF, config, versamentiAnno, regole),
    impostaCassaAnno(annoPrecedente, tutteF, config, versamentiAnnoPrecedente, regole),
  ]);

  const avvisi = [];
  const crediti = [];
  const annoChiuso = anno < Number(oggiRoma().slice(0, 4));

  // Soglia: oltre 100.000 € il regime cessa nell'anno stesso, F24 forfettario non applicabile.
  const sogliaUscita = regole.forfettario.sogliaUscitaImmediata ?? 100000;
  // La soglia vale sui ricavi/compensi incassati (L. 190/2014 c. 71), non sul reddito.
  if (datiN.ricavi > sogliaUscita) {
    return {
      annoFiscale: anno,
      regole: { anno: regole.anno, verificatoIl: regole.verificatoIl, confermatoIl: regole.confermatoIl ?? null, aggiornate: regole.aggiornate ?? true, provvisorie: regole.provvisorie ?? false, banner: regole.banner ?? null },
      scadenze: [],
      crediti: [],
      avvisi: ['Ricavi oltre 100.000 €: il regime forfettario cessa nell\'anno stesso. F24 forfettario non applicabile — consultare un commercialista.'],
    };
  }

  const sogliaUnicaSoluzione = regole.acconti?.sogliaUnicaSoluzione ?? 103;
  const percentualeAccontoN = regole.acconti?.percentualeAcconto ?? 100;
  const soggettoIsa = config.forfettario?.soggettoIsa ?? true;
  const ripartizione = soggettoIsa
    ? (regole.acconti?.ripartizioneSoggettoIsa ?? { prima: 50, seconda: 50 })
    : (regole.acconti?.ripartizioneNoIsa ?? { prima: 40, seconda: 60 });
  const maggiorazionePct = regole.scadenze?.proroga2026?.maggiorazione ?? 0.40;

  const codiciErario = regole.codiciTributo ?? {};
  const causaliInps = regole.causaliInps ?? {};
  const gestionePrevidenziale = config.forfettario?.gestionePrevidenziale ?? '';
  const altraCoperturaPrevidenziale = config.forfettario?.altraCoperturaPrevidenziale ?? false;

  // --- Imposta sostitutiva ---
  const impostaN = datiN.imposta;
  const impostaNm1 = datiNm1.imposta;

  // Saldo anno N
  const accontiVersatiN = accontiImpostaVersati(versamentiAnno, anno);
  const accontoCalcolatoNm1 = accontoNonDovuto(impostaNm1, regole) ? 0 : impostaNm1; // 100% dell'imposta anno precedente come stima acconti
  const accontiEffettiviN = accontiVersatiN ?? accontoCalcolatoNm1;
  if (accontiVersatiN === null) {
    avvisi.push(`Acconti imposta ${anno} non registrati con codice tributo: usata la stima dell'anno precedente.`);
  }
  const saldoImposta = roundEuro(impostaN - accontiEffettiviN);

  // Acconto anno N+1
  const accontoTotaleN1 = accontoNonDovuto(impostaN, regole) ? 0 : Number((impostaN * percentualeAccontoN / 100).toFixed(2));

  const unicaSoluzione = primaRataDaUnire(accontoTotaleN1, ripartizione.prima, sogliaUnicaSoluzione);

  // --- INPS gestione separata ---
  let saldoInps = null, accontoInpsTotaleN1 = null, accontiInpsN = null;
  if (gestionePrevidenziale === 'gestioneSeparata') {
    const inpsN = datiN.inps ?? 0;
    const inpsNm1 = datiNm1.inps ?? 0;
    // `inpsNm1` usa di proposito le regole di N: l'acconto per N si versa con l'aliquota di N (Circ. INPS 8/2026 §4.2),
    // come `accontoInpsAnnoSuccessivo` nel piano dell'anno prima.
    accontiInpsN = accontiInpsAnno(versamentiAnno, anno, inpsNm1);
    saldoInps = inpsN - roundEuro(accontiInpsN.importo); // in euro interi come RR5 colonna 16 della dichiarazione
    // Acconti N+1: reddito di N con l'aliquota di N+1 (Circ. INPS 8/2026 §4.2).
    const regoleN1 = await regoleAnno(anno + 1);
    accontoInpsTotaleN1 = accontoInpsAnnoSuccessivo(datiN.redditoForfettario, regoleN1, altraCoperturaPrevidenziale);
    if (regoleN1.anno === anno + 1 && regoleN1.daConfermare?.some((d) => d.campo.startsWith('inpsGestioneSeparata.'))) {
      avvisi.push(`Aliquota e massimale INPS ${anno + 1} non ancora pubblicati: acconti INPS ${anno + 1} calcolati con gli ultimi valori pubblicati.`);
    } else if (regoleN1.aggiornate === false) {
      const stato = await leggiPacchettoVersionato(anno + 1) ? 'confermate' : 'disponibili';
      avvisi.push(`Regole ${anno + 1} non ancora ${stato}: acconti INPS ${anno + 1} calcolati con l'aliquota ${regoleN1.anno}.`);
    }
    avvisi.push(accontiInpsN.avviso);
  }

  // --- Costruzione scadenze ---
  const scadenzeBase = scadenzeBaseAnno(anno + 1);
  const dataGiugno = scadenzeBase.find((s) => s.tipo === 'Saldo + I acconto imposta sostitutiva')?.data;
  const dataNovembre = scadenzeBase.find((s) => s.tipo === 'II acconto imposta sostitutiva')?.data;
  const dataInpsGiugno = scadenzeBase.find((s) => s.tipo === 'INPS gestione separata' && s.data <= dataNovembre)?.data ?? dataGiugno;
  const dataInpsNovembre = scadenzeBase.find((s) => s.tipo === 'INPS gestione separata' && s.data > dataInpsGiugno)?.data ?? dataNovembre;

  const causaleInteressiInps = causaliInps.interessi ?? 'DPPI';

  // Scadenza giugno: saldo + primo acconto
  const righeGiugno = [];
  if (saldoImposta > 0) {
    if (saldoImposta >= F24_MIN_RIGA) {
      righeGiugno.push({ sezione: 'erario', codice: codiciErario.impostaSostitutivaSaldo ?? '1792', annoRiferimento: anno, importo: saldoImposta, descrizione: `Saldo imposta sostitutiva ${anno}` });
    } else {
      avvisi.push(`Saldo imposta sostitutiva ${anno} (${saldoImposta} €) sotto la soglia minima di 1,03 €: riga F24 non dovuta.`);
    }
  } else if (saldoImposta < 0) {
    aggiungiCreditoStimato({ crediti, avvisi, annoChiuso, registrati: accontiVersatiN !== null }, { sezione: 'erario', importo: Math.abs(saldoImposta), descrizione: `Saldo ${anno} a credito (acconti > imposta)` });
  }
  if (accontoTotaleN1 > 0 && unicaSoluzione) {
    // Unica soluzione a novembre
  } else if (accontoTotaleN1 > 0) {
    const prima = Number((accontoTotaleN1 * ripartizione.prima / 100).toFixed(2));
    if (prima >= F24_MIN_RIGA) {
      righeGiugno.push({ sezione: 'erario', codice: codiciErario.impostaSostitutiva ?? '1790', annoRiferimento: anno + 1, importo: prima, descrizione: `I acconto imposta sostitutiva ${anno + 1}` });
    } else {
      avvisi.push(`I acconto imposta sostitutiva ${anno + 1} (${prima} €) sotto la soglia minima di 1,03 €: riga F24 non dovuta.`);
    }
  }
  // Due acconti INPS uguali, ciascuno il 40% del contributo dovuto (L. 662/1996 art. 1 c. 212): il totale è già
  // l'80%, quindi metà e metà, con il resto dell'arrotondamento sul secondo.
  const primaInps = accontoInpsTotaleN1 > 0 ? Number((accontoInpsTotaleN1 / 2).toFixed(2)) : 0;
  const secondaInps = accontoInpsTotaleN1 > 0 ? Number((accontoInpsTotaleN1 - primaInps).toFixed(2)) : 0;
  if (saldoInps !== null) {
    const causaleInps = altraCoperturaPrevidenziale ? (causaliInps.aliquotaRidotta ?? 'P10') : (causaliInps.ordinaria ?? 'PXX');
    if (saldoInps > 0) {
      if (saldoInps >= F24_MIN_RIGA) {
        righeGiugno.push({ sezione: 'inps', codice: causaleInps, annoRiferimento: anno, importo: saldoInps, descrizione: `Saldo contributi GS ${anno}` });
      } else {
        avvisi.push(`Saldo contributi GS ${anno} (${saldoInps} €) sotto la soglia minima di 1,03 €: riga F24 non dovuta.`);
      }
    } else if (saldoInps < 0) {
      aggiungiCreditoStimato({ crediti, avvisi, annoChiuso, registrati: accontiInpsN.registrati }, { sezione: 'inps', importo: Math.abs(saldoInps), descrizione: `Saldo INPS ${anno} a credito` });
    }
    if (accontoInpsTotaleN1 > 0) {
      if (primaInps >= F24_MIN_RIGA) {
        righeGiugno.push({ sezione: 'inps', codice: causaleInps, annoRiferimento: anno + 1, importo: primaInps, descrizione: `I acconto contributi GS ${anno + 1}` });
      } else {
        avvisi.push(`I acconto contributi GS ${anno + 1} (${primaInps} €) sotto la soglia minima di 1,03 €: riga F24 non dovuta.`);
      }
    }
  }

  // Scadenza novembre: secondo acconto
  const righeNovembre = [];
  if (accontoTotaleN1 > 0) {
    const seconda = unicaSoluzione
      ? accontoTotaleN1 // unica soluzione
      : Number((accontoTotaleN1 * ripartizione.seconda / 100).toFixed(2));
    if (seconda >= F24_MIN_RIGA) {
      righeNovembre.push({ sezione: 'erario', codice: codiciErario.impostaSostitutivaAcconto ?? '1791', annoRiferimento: anno + 1, importo: seconda, descrizione: `II acconto imposta sostitutiva ${anno + 1}` });
    } else {
      avvisi.push(`II acconto imposta sostitutiva ${anno + 1} (${seconda} €) sotto la soglia minima di 1,03 €: riga F24 non dovuta.`);
    }
  }
  if (saldoInps !== null && accontoInpsTotaleN1 > 0) {
    const causaleInps = altraCoperturaPrevidenziale ? (causaliInps.aliquotaRidotta ?? 'P10') : (causaliInps.ordinaria ?? 'PXX');
    if (secondaInps >= F24_MIN_RIGA) {
      righeNovembre.push({ sezione: 'inps', codice: causaleInps, annoRiferimento: anno + 1, importo: secondaInps, descrizione: `II acconto contributi GS ${anno + 1}` });
    } else {
      avvisi.push(`II acconto contributi GS ${anno + 1} (${secondaInps} €) sotto la soglia minima di 1,03 €: riga F24 non dovuta.`);
    }
  }

  // --- Cripto: plusvalenze (1715) e IVCA (1727/1728/1729) ---
  if (regole.cripto) {
    const riepilogo = await riepilogoAnnuale(anno);
    const accontiIvca = accontiIvcaVersati(versamentiAnno, anno);
    const cripto = righeCripto({
      anno,
      plusvalenze: riepilogo.plusvalenze,
      ivca: riepilogo.ivca,
      ivcaNm1: accontiIvca == null ? await calcolaIvca(anno - 1) : null,
      accontiVersati: accontiIvca,
      codici: regole.cripto.codiciTributo,
      annoChiuso,
      regole,
    });
    righeGiugno.push(...cripto.saldo);
    righeNovembre.push(...cripto.novembre);
    crediti.push(...cripto.crediti);
    avvisi.push(...cripto.avvisi);
  } else if ((await costruisciLotti()).length) {
    // Nessuna riga a 0 €: sarebbe errata nel modello F24. Avviso solo se ci sono BTC registrati.
    avvisi.push(`Regole cripto assenti per il ${anno}: plusvalenze e imposta IVCA non incluse nel piano. Riconferma le regole fiscali in Impostazioni.`);
  }

  // --- Rateizzazione saldo + I acconto (Step 7) ---
  // nRate letto da config (persistente tra route GET, PDF e POST /f24).
  const nRateRichieste = config.forfettario?.rateSaldo ?? 1;
  const maxRate = dataGiugno ? maxRateConsentite(dataGiugno) : 1;
  const nRate = Math.min(Math.max(1, nRateRichieste), maxRate);
  if (nRate < nRateRichieste) {
    avvisi.push(`Numero di rate richiesto (${nRateRichieste}) supera il massimo consentito (${maxRate}) con scadenza ${dataGiugno}: applicate ${maxRate} rate.`);
  }

  const scadenze = [];
  if (righeGiugno.length) {
    // Rateizzazione PRIMA della maggiorazione: ogni rata ha la propria maggiorazione.
    const scadenzeGiugno = rateizzaScadenza(
      { data: dataGiugno, dataInps: dataInpsGiugno, righe: righeGiugno, totale: Number(righeGiugno.reduce((t, r) => t + r.importo, 0).toFixed(2)), totaleConMaggiorazione: 0 },
      nRate,
      regole,
      config,
    );
    for (const sc of scadenzeGiugno) {
      const righeMagg = applicaMaggiorazioneRighe(sc.righe, maggiorazionePct, causaleInteressiInps);
      const totale = Number(sc.righe.reduce((t, r) => t + r.importo, 0).toFixed(2));
      const totaleConMaggiorazione = Number(righeMagg.reduce((t, r) => t + r.importo, 0).toFixed(2));
      // `righe` resta senza maggiorazione (somma = `totale`): chi paga entro la data non la deve.
      scadenze.push({ ...sc, totale, righeConMaggiorazione: righeMagg, totaleConMaggiorazione });
    }
  }
  if (righeNovembre.length) {
    const totale = Number(righeNovembre.reduce((t, r) => t + r.importo, 0).toFixed(2));
    scadenze.push({
      data: dataNovembre,
      dataInps: dataInpsNovembre,
      righe: righeNovembre,
      totale,
      totaleConMaggiorazione: totale,
      isNovembre: true,
    });
  }

  if (gestionePrevidenziale !== 'gestioneSeparata') {
    avvisi.push('Gestione previdenziale non configurata: righe INPS non incluse. Configura in Impostazioni → Regime forfettario.');
  }
  if (config.forfettario?.altreAttivitaCoefficienteDiverso === true) {
    avvisi.push('Hai dichiarato altre attività con coefficiente di redditività diverso: l\'app applica a tutti i ricavi un solo coefficiente, quindi reddito e importi stimati non tengono conto delle altre attività.');
  }
  if (regole.provvisorie) avvisi.push(regole.banner);

  return {
    annoFiscale: anno,
    regole: { anno: regole.anno, verificatoIl: regole.verificatoIl, confermatoIl: regole.confermatoIl ?? null, aggiornate: regole.aggiornate ?? true, provvisorie: regole.provvisorie ?? false, banner: regole.banner ?? null },
    scadenze,
    crediti,
    avvisi: avvisi.filter(Boolean),
    _dettagli: { impostaN, impostaNm1, saldoImposta, accontoTotaleN1, saldoInps, accontoInpsTotaleN1, nRate, maxRate },
  };
}

// K1: accantonamento teorico dell'anno `anno` + piano di cassa contro le uscite F24 che ne derivano.
export async function accantonamentoAnno(config, anno) {
  const regole = await regoleAnno(anno);
  const tutte = (await tutteLeFattureRisolte()).map(arricchisciStatoPagamento);
  const { incassateAnno } = await ricaviAnnoCassa(anno, tutte);
  const { coefficenteRedditivita, dataInizioAttivita, requisitiAliquotaRidotta = false,
    gestionePrevidenziale = '', altraCoperturaPrevidenziale = false } = config.forfettario;
  const gs = regole.inpsGestioneSeparata;
  const inps = gestionePrevidenziale === 'gestioneSeparata'
    ? { aliquota: altraCoperturaPrevidenziale ? (gs?.aliquotaAltreAttivita ?? 24) : (gs?.aliquota ?? 26.07), massimale: gs?.massimale ?? 119650 }
    : null;
  const acc = calcolaAccantonamento({
    incassi: incassateAnno.map((r) => ({ data: r.dataPagamento, importo: r.nettoAPagare })),
    coefficiente: coefficenteRedditivita,
    aliquotaImposta: await aliquotaImposta(dataInizioAttivita, anno, requisitiAliquotaRidotta),
    inps,
  });
  const piano = await stimaVersamenti(config, anno);
  return {
    anno, quotaPct: acc.quotaPct, accantonato: acc.accantonato, inpsConfigurata: inps !== null,
    piano: pianoCassaAccantonamento(acc.accantonato, piano.scadenze),
  };
}

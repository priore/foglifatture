// Generazione XML FatturaPA v1.2.2 per Regime Forfettario (Flat Tax).
// Segue esattamente lo schema del template Templates/IT11111111111_00008.xml:
// - RegimeFiscale RF19
// - Natura IVA N2.2 (ordinario forfettario) o N2.1 (clienti esteri B2B)
// - CessionarioCommittente adattato per clienti esteri (IdPaese/Nazione, CodiceDestinatario XXXXXXX, CAP 00000)
// - DatiBollo con BolloVirtuale/ImportoBollo se l'importo totale supera la soglia
// - DatiCassaPrevidenziale TC22 (rivalsa INPS 4%) se fattura.rivalsaInps > 0
// - Nessuna ritenuta d'acconto

import { usaDicitureTestoUnico } from '../lib/diciture.js';
import { testoXml, spezzaCausale } from '../lib/testoXml.js';
import { paeseDi } from './clienteEsteroService.js';

// Escapa i caratteri speciali XML per evitare di produrre un documento non valido.
function escapeXml(testo) {
  return testoXml(testo)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&apos;');
}

// Modalità di pagamento (specifiche FatturaPA) che riportano l'IBAN nel DettaglioPagamento.
const MODALITA_CON_IBAN = new Set(['MP05', 'MP19']);

function aggiungiGiorni(dataIso, giorni) {
  const d = new Date(`${dataIso}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + Number(giorni));
  return d.toISOString().slice(0, 10);
}

// DatiPagamento solo se la fattura ha il blocco `pagamento` congelato alla generazione:
// fatture senza (config senza IBAN, o generate prima di questa funzione) restano identiche.
function datiPagamentoXml(fattura, importoTotale) {
  const p = fattura.pagamento;
  if (!p || p.modalita === 'BTC' || (MODALITA_CON_IBAN.has(p.modalita) && !p.iban)) return '';
  const scadenza = fattura.dataScadenzaPagamento ?? aggiungiGiorni(fattura.data, p.giorniScadenza);
  // Rate (TP01): un DettaglioPagamento per rata con scadenza e importo propri; senza, pagamento unico (TP02).
  // Pagamento unico: ImportoTotaleDocumento (imponibile più rivalsa INPS; il bollo resta a carico del professionista).
  const rate = fattura.rate?.length ? fattura.rate : [{ scadenza, importo: importoTotale }];
  const dettaglio = (r) => [
    p.intestatario ? `<Beneficiario>${escapeXml(p.intestatario)}</Beneficiario>` : '',
    `<ModalitaPagamento>${escapeXml(p.modalita)}</ModalitaPagamento>`,
    `<DataScadenzaPagamento>${escapeXml(r.scadenza)}</DataScadenzaPagamento>`,
    `<ImportoPagamento>${formattaImporto(r.importo)}</ImportoPagamento>`,
    MODALITA_CON_IBAN.has(p.modalita) && p.istitutoFinanziario ? `<IstitutoFinanziario>${escapeXml(p.istitutoFinanziario)}</IstitutoFinanziario>` : '',
    MODALITA_CON_IBAN.has(p.modalita) ? `<IBAN>${escapeXml(p.iban)}</IBAN>` : '',
  ].filter(Boolean).map((riga) => `        ${riga}`).join('\n');
  const dettagli = rate.map((r) => `      <DettaglioPagamento>
${dettaglio(r)}
      </DettaglioPagamento>`).join('\n');
  return `    <DatiPagamento>
      <CondizioniPagamento>${fattura.rate?.length ? 'TP01' : 'TP02'}</CondizioniPagamento>
${dettagli}
    </DatiPagamento>\n`;
}

function formattaImporto(numero) {
  return Number(numero).toFixed(2);
}

// Il minor numero di decimali (da 2 a 8, i limiti dello schema) che supera il controllo.
function conDecimali(n, ok) {
  for (let d = 2; d < 8; d++) {
    const s = n.toFixed(d);
    if (ok(Number(s))) return s;
  }
  return n.toFixed(8);
}

// Quantita e PrezzoUnitario della riga: SDI 00423 vuole prezzo × quantità = PrezzoTotale con tolleranza 0,01.
// Due decimali bastano quasi sempre; ore come 160,3333 a 50 €/h ne chiedono di più.
// Fattura manuale (importo libero, senza timesheet): riga unica quantità 1.
export function quantitaPrezzoXml(fattura) {
  const prezzoReale = Number(fattura.tariffaOraria ?? fattura.imponibile);
  const totale = Number(formattaImporto(fattura.imponibile));
  const torna = (q, p) => Math.abs(q * p - totale) < 0.01 - 1e-9;
  // Prima la coppia a due decimali: se supera il controllo il documento resta quello di sempre (10,125 €/h → 10.13).
  const corta = { quantita: formattaImporto(fattura.oreTotali ?? 1), prezzo: formattaImporto(prezzoReale) };
  if (torna(Number(corta.quantita), Number(corta.prezzo))) return corta;
  const prezzo = conDecimali(prezzoReale, (x) => Math.abs(x - prezzoReale) < 1e-9);
  const quantita = conDecimali(Number(fattura.oreTotali ?? 1), (x) => torna(x, Number(prezzo)));
  return { quantita, prezzo };
}

const pulito = (v) => String(v ?? '').trim();
const maiuscolo = (v) => pulito(v).toUpperCase();

// I codici anagrafici vanno scritti come li vuole lo schema (senza spazi, maiuscoli dove il pattern lo chiede): il
// validatore li accetta anche «mi» o «20100 ». Solo nell'XML, i dati salvati restano come sono.
function anagraficaXml(fornitore, cliente) {
  return {
    fornitore: {
      ...fornitore, partitaIva: pulito(fornitore.partitaIva), codiceFiscale: maiuscolo(fornitore.codiceFiscale),
      cap: pulito(fornitore.cap), provincia: maiuscolo(fornitore.provincia),
      numeroCivico: String(fornitore.numeroCivico ?? '').replace(/\r\n|[\t\r\n]/g, ' '),
    },
    cliente: {
      ...cliente, partitaIva: pulito(cliente.partitaIva), cap: pulito(cliente.cap),
      provincia: maiuscolo(cliente.provincia), codiceDestinatarioSdi: maiuscolo(cliente.codiceDestinatarioSdi),
    },
  };
}

/**
 * Genera l'XML FatturaPA come stringa UTF-8.
 * @param {object} dati - { fornitore, cliente, fattura: { numero, data, descrizione, oreTotali,
 *   tariffaOraria, imponibile, bollo, bolloApplicabile, progressivoInvio, trattamentoEstero,
 *   valutaFattura: { codice, cambio, fonte, dataQuotazione } } }
 *   trattamentoEstero: congelato al momento di "Genera fattura" da clienteEsteroService.trattamentoCliente()
 *   valutaFattura: congelato alla generazione; null/assente = EUR
 */
export function generaXmlFatturaPA(dati) {
  const { fattura } = dati;
  const { fornitore, cliente } = anagraficaXml(dati.fornitore, dati.cliente);

  // trattamentoEstero congelato nella fattura: determina Natura IVA, diciture e dati anagrafici esteri.
  // null/assente = cliente IT, trattamento ordinario forfettario.
  const trattamento = fattura.trattamentoEstero ?? null;
  const estero = trattamento?.estero ?? false;
  const natura = trattamento?.natura ?? 'N2.2';
  const causaliEstere = (trattamento?.causali ?? []).filter((c) => c?.trim()); // mai una Causale vuota

  // Per clienti esteri: CodiceDestinatario XXXXXXX, CAP 00000, no Provincia, IdPaese del cliente
  const paeseCliente = estero ? paeseDi(cliente) : 'IT';
  const codiceDestinatario = estero ? 'XXXXXXX' : escapeXml(cliente.codiceDestinatarioSdi);
  const capCliente = estero ? '00000' : escapeXml(cliente.cap);
  const provinciaCliente = estero ? '' : `\n        <Provincia>${escapeXml(cliente.provincia)}</Provincia>`;

  // Aziende UE: AltriDatiGestionali INVCONT su ogni riga (guida AdE alla compilazione)
  const altriDatiInvCont = (estero && trattamento?.intrastat)
    ? `        <AltriDatiGestionali>
          <TipoDato>INVCONT</TipoDato>
          <RiferimentoTesto>Inversione contabile</RiferimentoTesto>
        </AltriDatiGestionali>\n`
    : '';

  // Letto da fattura (congelato al momento di "Genera fattura" in invoiceRoutes.js),
  // mai da cliente: la clausola BTC è pattuita all'emissione e non deve cambiare
  // retroattivamente se il flag cliente viene modificato dopo.
  const causali = (testi) => testi.flatMap((c) => spezzaCausale(c)).map((c) => `\n        <Causale>${escapeXml(c)}</Causale>`).join('');
  const causaleBtc = fattura.pagamentoBtc && fattura.causaleBtc ? causali([fattura.causaleBtc]) : '';

  // Causali aggiuntive per clienti esteri (dicitura normativa), precedono la causale bollo e BTC
  const causaliEstereXml = causali(causaliEstere);

  // TD04 (nota di credito): `fatturaOrigine` {numero, data} è il documento stornato, riportato in
  // DatiFattureCollegate. Importi positivi: il segno è dato dal tipo documento.
  const tipoDocumento = fattura.tipoDocumento ?? 'TD01';
  const datiFattureCollegate = fattura.fatturaOrigine
    ? `
      <DatiFattureCollegate>
        <IdDocumento>${escapeXml(fattura.fatturaOrigine.numero)}</IdDocumento>
        <Data>${escapeXml(fattura.fatturaOrigine.data)}</Data>
      </DatiFattureCollegate>`
    : '';

  // La lett. a) dell'art. 234 vale solo per le operazioni nazionali: in N2.1 l'IVA la dichiara la causale estera
  // congelata; se manca, una frase senza articoli (N2.1 = fuori dal requisito di territorialità).
  const ivaDal2027 = natura !== 'N2.1'
    ? ["Operazione senza applicazione dell'IVA ai sensi dell'art. 234, comma 1, lett. a), D.Lgs. 19 giugno 2026, n. 117."]
    : causaliEstere.length ? [] : [`${trattamento?.intrastat ? 'Inversione contabile. ' : ''}Operazione non soggetta ad IVA per mancanza del requisito di territorialità.`];
  const dicitureForfettario = usaDicitureTestoUnico(fattura.data)
    ? [
      ...ivaDal2027,
      "Compenso non soggetto a ritenuta d'acconto ai sensi dell'art. 235, comma 4, D.Lgs. 19 giugno 2026, n. 117: il reddito cui le somme afferiscono risulta soggetto a imposta sostitutiva.",
    ]
    : [
      "Operazione senza applicazione dell'IVA ai sensi dell'art.1, comma 58, Legge 190/2014, regime forfetario.",
      "Operazione senza applicazione della ritenuta alla fonte a titolo di acconto ai sensi dell'art.1, comma 67, Legge 190/2014.",
    ];
  // Testo fisso con soli apostrofi, validi in un nodo XML: niente escape, i documenti fino al 2026 restano identici.
  const causaliForfettario = dicitureForfettario.map((c) => `        <Causale>${c}</Causale>`).join('\n');

  const causaleBollo = usaDicitureTestoUnico(fattura.data)
    ? "Imposta di bollo assolta ai sensi dell'art. 6, comma 2, del DM 17 giugno 2014."
    : "Imposta di bollo assolta in modo virtuale ai sensi dell'articolo 15 del d.p.r. 642/1972 e del DM 17/06/2014.";

  const datiBollo = fattura.bolloApplicabile
    ? `        <DatiBollo>
          <BolloVirtuale>SI</BolloVirtuale>
          <ImportoBollo>${formattaImporto(fattura.bollo)}</ImportoBollo>
        </DatiBollo>\n`
    : '';

  // La rivalsa INPS (se > 0) è addebitata al cliente (L. 662/96 c. 212) e va nel totale.
  // Il bollo resta a carico del professionista: non sommato al totale.
  const rivalsaInps = fattura.rivalsaInps ?? 0;
  const importoTotale = Number((fattura.imponibile + rivalsaInps).toFixed(2));

  // Valuta fattura (congelata alla generazione; null/assente = EUR). Gli importi dell'app sono sempre in euro (tariffa,
  // incassi, calcolo forfettario), quindi Divisa resta EUR e il corrispettivo nella valuta estera va in Causale con cambio,
  // data e fonte: una Divisa estera con importi in euro dichiarerebbe cifre sbagliate.
  const valutaFattura = fattura.valutaFattura ?? null;
  const causaleValuta = (valutaFattura && valutaFattura.codice !== 'EUR')
    ? causali([`Corrispettivo pari a ${formattaImporto(Math.round(importoTotale * Number(valutaFattura.cambio) * 100) / 100)} ${valutaFattura.codice} al cambio ${Number(Number(valutaFattura.cambio).toFixed(6))} ${valutaFattura.codice}/EUR del ${valutaFattura.dataQuotazione ?? ''} (fonte: ${valutaFattura.fonte ?? 'Banca d\'Italia'})`])
    : '';

  const datiCassaPrevidenzialeXml = rivalsaInps > 0
    ? `        <DatiCassaPrevidenziale>
          <TipoCassa>TC22</TipoCassa>
          <AlCassa>4.00</AlCassa>
          <ImportoContributoCassa>${formattaImporto(rivalsaInps)}</ImportoContributoCassa>
          <ImponibileCassa>${formattaImporto(fattura.imponibile)}</ImponibileCassa>
          <AliquotaIVA>0.00</AliquotaIVA>
          <Natura>${escapeXml(natura)}</Natura>
        </DatiCassaPrevidenziale>\n`
    : '';

  const riga = quantitaPrezzoXml(fattura);
  // NumeroCivico è facoltativo ma, se presente, ha almeno un carattere: vuoto si omette.
  const numeroCivico = testoXml(fornitore.numeroCivico).trim()
    ? `\n        <NumeroCivico>${escapeXml(fornitore.numeroCivico)}</NumeroCivico>`
    : '';

  return `<?xml version="1.0" encoding="UTF-8"?>
<ns2:FatturaElettronica xmlns:ns2="http://ivaservizi.agenziaentrate.gov.it/docs/xsd/fatture/v1.2" versione="FPR12">
  <FatturaElettronicaHeader>
    <DatiTrasmissione>
      <IdTrasmittente>
        <IdPaese>IT</IdPaese>
        <IdCodice>${escapeXml(fornitore.codiceFiscale)}</IdCodice>
      </IdTrasmittente>
      <ProgressivoInvio>${escapeXml(fattura.progressivoInvio)}</ProgressivoInvio>
      <FormatoTrasmissione>FPR12</FormatoTrasmissione>
      <CodiceDestinatario>${codiceDestinatario}</CodiceDestinatario>
    </DatiTrasmissione>
    <CedentePrestatore>
      <DatiAnagrafici>
        <IdFiscaleIVA>
          <IdPaese>IT</IdPaese>
          <IdCodice>${escapeXml(fornitore.partitaIva)}</IdCodice>
        </IdFiscaleIVA>
        <CodiceFiscale>${escapeXml(fornitore.codiceFiscale)}</CodiceFiscale>
        <Anagrafica>
          <Denominazione>${escapeXml(fornitore.denominazione)}</Denominazione>
        </Anagrafica>
        <RegimeFiscale>RF19</RegimeFiscale>
      </DatiAnagrafici>
      <Sede>
        <Indirizzo>${escapeXml(fornitore.indirizzo)}</Indirizzo>${numeroCivico}
        <CAP>${escapeXml(fornitore.cap)}</CAP>
        <Comune>${escapeXml(fornitore.comune)}</Comune>
        <Provincia>${escapeXml(fornitore.provincia)}</Provincia>
        <Nazione>IT</Nazione>
      </Sede>
    </CedentePrestatore>
    <CessionarioCommittente>
      <DatiAnagrafici>
        <IdFiscaleIVA>
          <IdPaese>${escapeXml(paeseCliente)}</IdPaese>
          <IdCodice>${escapeXml(cliente.partitaIva)}</IdCodice>
        </IdFiscaleIVA>${estero ? '' : `
        <CodiceFiscale>${escapeXml(cliente.partitaIva)}</CodiceFiscale>`}
        <Anagrafica>
          <Denominazione>${escapeXml(cliente.denominazione)}</Denominazione>
        </Anagrafica>
      </DatiAnagrafici>
      <Sede>
        <Indirizzo>${escapeXml(cliente.indirizzo)}</Indirizzo>
        <CAP>${capCliente}</CAP>
        <Comune>${escapeXml(cliente.comune)}</Comune>${provinciaCliente}
        <Nazione>${escapeXml(paeseCliente)}</Nazione>
      </Sede>
    </CessionarioCommittente>
  </FatturaElettronicaHeader>
  <FatturaElettronicaBody>
    <DatiGenerali>
      <DatiGeneraliDocumento>
        <TipoDocumento>${tipoDocumento}</TipoDocumento>
        <Divisa>EUR</Divisa>
        <Data>${escapeXml(fattura.data)}</Data>
        <Numero>${escapeXml(fattura.numero)}</Numero>
${datiBollo}${datiCassaPrevidenzialeXml}        <ImportoTotaleDocumento>${formattaImporto(importoTotale)}</ImportoTotaleDocumento>
${causaliForfettario}${fattura.bolloApplicabile ? `
        <Causale>${causaleBollo}</Causale>` : ''}${causaliEstereXml}${causaleValuta}${causaleBtc}
      </DatiGeneraliDocumento>${datiFattureCollegate}
    </DatiGenerali>
    <DatiBeniServizi>
      <DettaglioLinee>
        <NumeroLinea>1</NumeroLinea>
        <Descrizione>${escapeXml(fattura.descrizione)}</Descrizione>
        <Quantita>${riga.quantita}</Quantita>
        <PrezzoUnitario>${riga.prezzo}</PrezzoUnitario>
        <PrezzoTotale>${formattaImporto(fattura.imponibile)}</PrezzoTotale>
        <AliquotaIVA>0.00</AliquotaIVA>
        <Natura>${escapeXml(natura)}</Natura>
${altriDatiInvCont}      </DettaglioLinee>
      <DatiRiepilogo>
        <AliquotaIVA>0.00</AliquotaIVA>
        <Natura>${escapeXml(natura)}</Natura>
        <ImponibileImporto>${formattaImporto(importoTotale)}</ImponibileImporto>
        <Imposta>0.00</Imposta>
      </DatiRiepilogo>
    </DatiBeniServizi>
${datiPagamentoXml(fattura, importoTotale)}  </FatturaElettronicaBody>
</ns2:FatturaElettronica>
`;
}

// Nome file conforme allo standard: IT<P.IVA>_<PROGRESSIVO>.xml. Il progressivo è
// alfanumerico libero (spec FatturaPA, max 10 caratteri) — non un numero a lunghezza fissa.
export function generaNomeFileXml(fornitore, progressivo) {
  return `IT${pulito(fornitore.partitaIva)}_${progressivo}.xml`;
}

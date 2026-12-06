// Guardie condivise dai test che percorrono tutte le rotte.
// - guardiaRete: nessuna connessione verso la rete reale. Consentiti solo 127.0.0.1/localhost e il download del
//   modello PDF ufficiale dal sito AdE (il modello non si ridistribuisce; stessa eccezione di fiscale.test.js).
//   Copre fetch e i trasporti Node (http/https.request, net.Socket.connect).
// - watchdog: un thread separato termina il processo se il test non finisce nel tempo dato, perché un ciclo
//   sincrono in una rotta bloccherebbe anche l'event loop del test e la suite non fallirebbe mai.
import http from 'node:http';
import https from 'node:https';
import net from 'node:net';
import { Worker } from 'node:worker_threads';

const LOCALI = new Set(['127.0.0.1', 'localhost', '::1']);
const AdE = /(^|\.)agenziaentrate\.gov\.it$/;

export function guardiaRete() {
  const violazioni = [];
  const nudo = (h) => String(h).replace(/^\[|\]$/g, ''); // [::1] -> ::1
  const consentito = (host) => LOCALI.has(nudo(host)) || AdE.test(nudo(host));
  const hostDi = (u) => { try { return nudo(new URL(u instanceof Request ? u.url : String(u)).hostname); } catch { return `url-non-valido:${u}`; } };
  const originali = { fetch: globalThis.fetch, httpReq: http.request, httpsReq: https.request, connect: net.Socket.prototype.connect };

  globalThis.fetch = (url, init) => {
    const host = hostDi(url);
    if (!consentito(host)) { violazioni.push(host); return Promise.reject(new Error(`rete bloccata nel test: ${host}`)); }
    return originali.fetch(url, init);
  };
  const avvolgi = (orig) => function (...args) {
    const a = args[0];
    const host = typeof a === 'string' || a instanceof URL ? hostDi(a) : nudo(a?.hostname ?? a?.host ?? 'localhost');
    if (!consentito(host)) { violazioni.push(String(host)); throw new Error(`rete bloccata nel test: ${host}`); }
    return orig.apply(this, args);
  };
  http.request = avvolgi(originali.httpReq);
  https.request = avvolgi(originali.httpsReq);
  net.Socket.prototype.connect = function (...args) {
    const o = Array.isArray(args[0]) ? args[0][0] : args[0]; // net.connect passa gli argomenti già normalizzati in un array
    const host = o && typeof o === 'object' ? (o.host ?? 'localhost') : (typeof o === 'number' ? (typeof args[1] === 'string' ? args[1] : 'localhost') : 'localhost');
    if (!consentito(host)) { violazioni.push(String(host)); throw new Error(`rete bloccata nel test: ${host}`); }
    return originali.connect.apply(this, args);
  };

  return {
    violazioni,
    ripristina() {
      globalThis.fetch = originali.fetch; http.request = originali.httpReq; https.request = originali.httpsReq;
      net.Socket.prototype.connect = originali.connect;
    },
  };
}

export function watchdog(ms, nome) {
  const w = new Worker(`setTimeout(() => { console.error('WATCHDOG: ${nome} bloccato oltre ${ms} ms (ciclo sincrono in una rotta?)'); process.kill(${process.pid}, 'SIGKILL'); }, ${ms});`, { eval: true });
  w.unref();
  return () => w.terminate();
}

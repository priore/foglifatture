import { deflateRawSync } from 'node:zlib';

// Costruisce uno ZIP valido (local header + central directory + EOCD) per i test.
export function creaZip(voci) {
  const locali = [];
  const centrali = [];
  let offset = 0;
  for (const { nome, contenuto, metodo = 8 } of voci) {
    const dati = metodo === 8 ? deflateRawSync(contenuto) : contenuto;
    const nomeBuf = Buffer.from(nome);
    const locale = Buffer.alloc(30);
    locale.writeUInt32LE(0x04034b50, 0);
    locale.writeUInt16LE(metodo, 8);
    locale.writeUInt32LE(dati.length, 18);
    locale.writeUInt32LE(contenuto.length, 22);
    locale.writeUInt16LE(nomeBuf.length, 26);
    const centrale = Buffer.alloc(46);
    centrale.writeUInt32LE(0x02014b50, 0);
    centrale.writeUInt16LE(metodo, 10);
    centrale.writeUInt32LE(dati.length, 20);
    centrale.writeUInt32LE(contenuto.length, 24);
    centrale.writeUInt16LE(nomeBuf.length, 28);
    centrale.writeUInt32LE(offset, 42);
    locali.push(locale, nomeBuf, dati);
    centrali.push(centrale, nomeBuf);
    offset += 30 + nomeBuf.length + dati.length;
  }
  const dirCentrale = Buffer.concat(centrali);
  const eocd = Buffer.alloc(22);
  eocd.writeUInt32LE(0x06054b50, 0);
  eocd.writeUInt16LE(voci.length, 10);
  eocd.writeUInt32LE(dirCentrale.length, 12);
  eocd.writeUInt32LE(offset, 16);
  return Buffer.concat([...locali, dirCentrale, eocd]);
}

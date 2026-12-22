import { strFromU8, strToU8, unzipSync, zipSync } from 'fflate';
import type { ZipCodec } from '../application/ports.js';

/** ADAPTADOR: ZIP con fflate (JavaScript puro, sin binarios nativos). */
export const fflateZip: ZipCodec = {
  readEntry(base64Zip, entryName) {
    const files = unzipSync(Buffer.from(base64Zip, 'base64'));
    const entry = files[entryName];
    if (!entry) throw new Error(`no contiene ${entryName}`);
    return strFromU8(entry);
  },
  writeSingle(entryName, content) {
    return Buffer.from(zipSync({ [entryName]: strToU8(content) })).toString('base64');
  },
};

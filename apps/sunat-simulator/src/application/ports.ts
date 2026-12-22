import type { BillDocument } from '../domain/bill-document.js';

/** PUERTO: lee el ZIP en base64 y devuelve el texto de un archivo de adentro. */
export interface ZipCodec {
  /** Lanza error si el ZIP está roto o no tiene ese archivo. */
  readEntry(base64Zip: string, entryName: string): string;
  /** Arma un ZIP con un solo archivo de texto y lo devuelve en base64. */
  writeSingle(entryName: string, content: string): string;
}

/** PUERTO: convierte el XML UBL en los datos que se validan. */
export interface UblReader {
  /** Lanza error si el XML no se puede leer. */
  read(xml: string): BillDocument;
}

/** PUERTO: dónde quedan los comprobantes aceptados (en memoria: se pierden al reiniciar). */
export interface BillRegistry {
  has(key: string): boolean;
  add(key: string, cdrXml: string): void;
}

/** Credenciales del encabezado WS-Security: usuario = RUC + usuario SOL. */
export interface Credentials {
  username: string;
  password: string;
}

import { SunatError } from './sunat-error.js';

/** Tipos de comprobante que acepta el simulador (catálogo 01 de SUNAT). */
export const DOCUMENT_TYPES = { '01': 'Factura', '03': 'Boleta' } as const;
export type DocumentType = keyof typeof DOCUMENT_TYPES;

/** Lo que dice el nombre del archivo: quién emite y qué comprobante es. */
export interface BillFileName {
  ruc: string;
  type: DocumentType;
  series: string;
  /** Sin ceros a la izquierda: "00000012" → 12. */
  number: number;
  /** "B001-00000012", como aparece en el XML. */
  documentId: string;
  /** Nombre sin extensión: el XML dentro del ZIP se llama igual, con .xml. */
  baseName: string;
}

// RUC (11 dígitos) - tipo (01 o 03) - serie (F o B + 3) - número (hasta 8 dígitos) .zip
// La serie de una factura empieza con F; la de una boleta, con B.
const FILE_NAME = /^(\d{11})-(01|03)-([FB][A-Z0-9]{3})-(\d{1,8})\.zip$/;

export function parseFileName(fileName: string): BillFileName {
  const match = FILE_NAME.exec(fileName);
  if (!match) throw new SunatError('INVALID_FILE_NAME', fileName);
  const [, ruc, type, series, digits] = match as unknown as [
    string,
    string,
    DocumentType,
    string,
    string,
  ];
  const expectedPrefix = type === '01' ? 'F' : 'B';
  if (!series.startsWith(expectedPrefix)) {
    throw new SunatError(
      'INVALID_FILE_NAME',
      `la serie de un tipo ${type} empieza con ${expectedPrefix}`,
    );
  }
  const number = Number(digits);
  return {
    ruc,
    type,
    series,
    number,
    documentId: `${series}-${String(number).padStart(8, '0')}`,
    baseName: fileName.slice(0, -'.zip'.length),
  };
}

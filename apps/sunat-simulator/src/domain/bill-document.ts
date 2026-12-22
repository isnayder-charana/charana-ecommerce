import type { BillFileName } from './file-name.js';
import { SunatError } from './sunat-error.js';

/**
 * Lo que el simulador necesita de un comprobante, ya sacado del XML UBL.
 * Los montos van en centavos (enteros) para no sumar decimales con errores
 * de redondeo, igual que Money en la API.
 */
export interface BillDocument {
  /** cbc:ID, por ejemplo "B001-00000012". */
  id: string;
  issuerRuc: string;
  currency: string;
  lines: { lineExtensionCents: number; taxCents: number }[];
  lineExtensionCents: number; // valor de venta: sin IGV
  taxCents: number; // IGV
  payableCents: number; // importe total
}

/** El IGV en Perú es 18 %. Se permite 1 centavo de diferencia por redondeo. */
export const IGV_RATE = 0.18;
const TOLERANCE_CENTS = 1;

const close = (a: number, b: number) => Math.abs(a - b) <= TOLERANCE_CENTS;
const sum = (values: number[]) => values.reduce((total, value) => total + value, 0);

/**
 * Las reglas que el simulador revisa (una pequeña parte de las de SUNAT).
 * Si alguna falla, el comprobante se RECHAZA con su código.
 */
export function validateBill(file: BillFileName, bill: BillDocument): void {
  if (bill.id !== file.documentId) {
    throw new SunatError('ID_MISMATCH', `${bill.id} ≠ ${file.documentId}`);
  }
  if (bill.issuerRuc !== file.ruc) throw new SunatError('RUC_MISMATCH', bill.issuerRuc);
  if (bill.lines.length === 0) throw new SunatError('NO_LINES');
  if (!close(sum(bill.lines.map((l) => l.lineExtensionCents)), bill.lineExtensionCents)) {
    throw new SunatError('LINES_TOTAL_MISMATCH');
  }
  const expectedTax = Math.round(bill.lineExtensionCents * IGV_RATE);
  // Cada línea redondea su IGV: la suma puede alejarse 1 centavo por línea.
  const taxTolerance = Math.max(TOLERANCE_CENTS, bill.lines.length);
  if (
    Math.abs(bill.taxCents - expectedTax) > taxTolerance ||
    !close(sum(bill.lines.map((l) => l.taxCents)), bill.taxCents)
  ) {
    throw new SunatError('TAX_MISMATCH');
  }
  if (!close(bill.lineExtensionCents + bill.taxCents, bill.payableCents)) {
    throw new SunatError('PAYABLE_MISMATCH');
  }
}

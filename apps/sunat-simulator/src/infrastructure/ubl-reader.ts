import { XMLParser } from 'fast-xml-parser';
import type { UblReader } from '../application/ports.js';
import type { BillDocument } from '../domain/bill-document.js';

// removeNSPrefix: "cbc:ID" se lee como "ID" (no nos importa el prefijo).
// parseTagValue false: "00000012" sigue siendo texto, no el número 12.
// isArray: InvoiceLine es una lista aunque venga una sola línea.
const parser = new XMLParser({
  removeNSPrefix: true,
  ignoreAttributes: false,
  attributeNamePrefix: '@',
  parseTagValue: false,
  isArray: (name) => name === 'InvoiceLine',
});

type Node = Record<string, unknown>;

/** "123.45" o { "#text": "123.45", "@currencyID": "USD" } → 12345 */
function cents(value: unknown, field: string): number {
  const text = typeof value === 'object' && value !== null ? (value as Node)['#text'] : value;
  if (typeof text !== 'string' || !/^-?\d+(\.\d{1,2})?$/.test(text)) {
    throw new Error(`monto inválido en ${field}`);
  }
  return Math.round(Number(text) * 100);
}

function child(node: unknown, ...path: string[]): unknown {
  let current = node;
  for (const key of path) {
    if (typeof current !== 'object' || current === null || !(key in current)) {
      throw new Error(`falta ${path.join('/')}`);
    }
    current = (current as Node)[key];
  }
  return current;
}

const text = (node: unknown, ...path: string[]): string => {
  const value = child(node, ...path);
  const raw = typeof value === 'object' && value !== null ? (value as Node)['#text'] : value;
  if (typeof raw !== 'string') throw new Error(`falta ${path.join('/')}`);
  return raw;
};

/** ADAPTADOR: lee los campos que valida el simulador de un XML UBL 2.1 (Invoice). */
export const fastXmlUblReader: UblReader = {
  read(xml): BillDocument {
    const doc = parser.parse(xml) as Node;
    const invoice = child(doc, 'Invoice');
    const lines = ((invoice as Node).InvoiceLine as unknown[] | undefined) ?? [];
    return {
      id: text(invoice, 'ID'),
      issuerRuc: text(invoice, 'AccountingSupplierParty', 'Party', 'PartyIdentification', 'ID'),
      currency: text(invoice, 'DocumentCurrencyCode'),
      lines: lines.map((line, i) => ({
        lineExtensionCents: cents(child(line, 'LineExtensionAmount'), `línea ${i + 1}`),
        taxCents: cents(child(line, 'TaxTotal', 'TaxAmount'), `IGV de la línea ${i + 1}`),
      })),
      lineExtensionCents: cents(
        child(invoice, 'LegalMonetaryTotal', 'LineExtensionAmount'),
        'LineExtensionAmount',
      ),
      taxCents: cents(child(invoice, 'TaxTotal', 'TaxAmount'), 'TaxAmount'),
      payableCents: cents(child(invoice, 'LegalMonetaryTotal', 'PayableAmount'), 'PayableAmount'),
    };
  },
};

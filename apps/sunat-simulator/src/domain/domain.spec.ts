import { type BillDocument, validateBill } from './bill-document.js';
import { parseFileName } from './file-name.js';
import { SunatError } from './sunat-error.js';

const codeOf = (fn: () => unknown): string | undefined => {
  try {
    fn();
  } catch (error) {
    return error instanceof SunatError ? error.code : 'otro error';
  }
  return undefined;
};

describe('parseFileName', () => {
  it('lee RUC, tipo, serie y número', () => {
    expect(parseFileName('20000000001-03-B001-12.zip')).toEqual({
      ruc: '20000000001',
      type: '03',
      series: 'B001',
      number: 12,
      documentId: 'B001-00000012',
      baseName: '20000000001-03-B001-12',
    });
  });

  it.each([
    'B001-1.zip', // sin RUC
    '20000000001-03-B001-00000001.xml', // no es .zip
    '20000000001-07-B001-1.zip', // tipo no soportado
    '20000000001-03-F001-1.zip', // boleta con serie de factura
    '20000000001-01-B001-1.zip', // factura con serie de boleta
  ])('rechaza %s con 0151', (name) => {
    expect(codeOf(() => parseFileName(name))).toBe('0151');
  });
});

describe('validateBill', () => {
  const file = parseFileName('20000000001-03-B001-1.zip');
  const bill: BillDocument = {
    id: 'B001-00000001',
    issuerRuc: '20000000001',
    currency: 'USD',
    lines: [
      { lineExtensionCents: 6000, taxCents: 1080 },
      { lineExtensionCents: 4000, taxCents: 720 },
    ],
    lineExtensionCents: 10000,
    taxCents: 1800,
    payableCents: 11800,
  };

  it('acepta una boleta que cuadra', () => {
    expect(codeOf(() => validateBill(file, bill))).toBeUndefined();
  });

  it.each<[string, Partial<BillDocument>]>([
    ['2001', { id: 'B001-00000002' }],
    ['0154', { issuerRuc: '20999999999' }],
    ['2002', { lines: [] }],
    ['2003', { lineExtensionCents: 9000 }],
    ['2004', { taxCents: 1500, lines: [{ lineExtensionCents: 10000, taxCents: 1500 }] }],
    ['2005', { payableCents: 12000 }],
  ])('rechaza con %s', (code, change) => {
    expect(codeOf(() => validateBill(file, { ...bill, ...change }))).toBe(code);
  });

  it('tolera 1 centavo de redondeo por línea en el IGV', () => {
    // 3 líneas de 33.33: cada IGV se redondea a 6.00 → 18.00, y el 18 % del total (99.99) es 18.00.
    const lines = Array.from({ length: 3 }, () => ({ lineExtensionCents: 3333, taxCents: 600 }));
    expect(
      codeOf(() =>
        validateBill(file, {
          ...bill,
          lines,
          lineExtensionCents: 9999,
          taxCents: 1800,
          payableCents: 11799,
        }),
      ),
    ).toBeUndefined();
  });

  it('agrega el detalle al mensaje del error', () => {
    expect(() => validateBill(file, { ...bill, id: 'B001-00000009' })).toThrow(
      'no coinciden con el nombre del archivo: B001-00000009 ≠ B001-00000001',
    );
  });
});

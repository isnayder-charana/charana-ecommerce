import { boletaXml } from '../testing/boleta.js';
import { fastXmlUblReader } from './ubl-reader.js';

describe('fastXmlUblReader', () => {
  it('lee montos en centavos y una lista de líneas', () => {
    const bill = fastXmlUblReader.read(
      boletaXml({
        lines: [
          { description: 'Cable', quantity: 2, lineExtension: '20.00', tax: '3.60' },
          { description: 'Mouse', quantity: 1, lineExtension: '80', tax: '14.40' },
        ],
      }),
    );
    expect(bill).toEqual({
      id: 'B001-00000001',
      issuerRuc: '20000000001',
      currency: 'USD',
      lines: [
        { lineExtensionCents: 2000, taxCents: 360 },
        { lineExtensionCents: 8000, taxCents: 1440 },
      ],
      lineExtensionCents: 10000,
      taxCents: 1800,
      payableCents: 11800,
    });
  });

  it('lee una boleta sin líneas como lista vacía', () => {
    expect(fastXmlUblReader.read(boletaXml({ lines: [] })).lines).toEqual([]);
  });

  it('falla si falta un campo obligatorio', () => {
    expect(() => fastXmlUblReader.read('<Invoice/>')).toThrow('falta ID');
  });

  it('falla si un monto no es un número con 2 decimales', () => {
    expect(() => fastXmlUblReader.read(boletaXml({ payable: '118,00' }))).toThrow(
      'monto inválido en PayableAmount',
    );
  });
});

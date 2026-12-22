import { InvalidInvoiceError, InvalidInvoiceTransitionError } from './errors.js';
import { BOLETA_SERIES, draftInvoice, Invoice } from './invoice.js';
import { createInvoiceLine } from './invoice-line.js';

const issuedAt = new Date('2026-12-22T15:00:00Z');
const order = {
  orderId: 'ord-1',
  currency: 'USD',
  lines: [
    { description: 'Audífonos', quantity: 1, unitPriceCents: 5999 },
    { description: 'Cable', quantity: 2, unitPriceCents: 1299 },
  ],
  issuedAt,
};

describe('createInvoiceLine', () => {
  it('separa el IGV del precio que pagó el cliente', () => {
    expect(
      createInvoiceLine({ description: ' Mouse ', quantity: 1, unitPriceCents: 11800 }),
    ).toEqual({
      description: 'Mouse',
      quantity: 1,
      unitPriceCents: 11800,
      totalCents: 11800,
      lineExtensionCents: 10000,
      taxCents: 1800,
    });
  });

  it('venta + IGV siempre da el total exacto, aunque haya redondeo', () => {
    const line = createInvoiceLine({ description: 'Cable', quantity: 3, unitPriceCents: 1299 });
    expect(line.lineExtensionCents).toBe(3303); // 3897 / 1.18 = 3302.54…
    expect(line.lineExtensionCents + line.taxCents).toBe(3897);
  });

  it.each([
    [{ description: '  ', quantity: 1, unitPriceCents: 1 }, 'descripción'],
    [{ description: 'x'.repeat(251), quantity: 1, unitPriceCents: 1 }, 'descripción'],
    [{ description: 'x', quantity: 0, unitPriceCents: 1 }, 'cantidad'],
    [{ description: 'x', quantity: 1.5, unitPriceCents: 1 }, 'cantidad'],
    [{ description: 'x', quantity: 1, unitPriceCents: -1 }, 'precio'],
    [{ description: 'x', quantity: 1, unitPriceCents: 9.5 }, 'precio'],
  ])('rechaza %o', (input, field) => {
    expect(() => createInvoiceLine(input)).toThrow(new RegExp(field));
  });
});

describe('draftInvoice', () => {
  it('suma las líneas y usa la serie de boletas', () => {
    const draft = draftInvoice(order);
    expect(draft).toMatchObject({
      orderId: 'ord-1',
      series: BOLETA_SERIES,
      payableCents: 5999 + 2 * 1299,
      issuedAt,
    });
    expect(draft.lineExtensionCents + draft.taxCents).toBe(draft.payableCents);
  });

  it.each([
    [{ orderId: ' ' }, 'pedido'],
    [{ currency: 'usd' }, 'moneda'],
    [{ lines: [] }, 'al menos una línea'],
    [{ lines: Array.from({ length: 101 }, () => order.lines[0]!) }, 'máximo 100'],
  ])('rechaza %o', (change, message) => {
    expect(() => draftInvoice({ ...order, ...change })).toThrow(InvalidInvoiceError);
    expect(() => draftInvoice({ ...order, ...change })).toThrow(new RegExp(message));
  });
});

describe('Invoice', () => {
  const fresh = () => Invoice.fromDraft(draftInvoice(order), 'inv-1', 12);

  it('nace PENDING, con número y versión 1', () => {
    const invoice = fresh();
    expect(invoice.documentId).toBe('B001-00000012');
    expect(invoice.toPrimitives()).toMatchObject({
      status: 'PENDING',
      attempts: 0,
      version: 1,
      number: 12,
    });
    expect([invoice.id, invoice.orderId, invoice.status, invoice.version]).toEqual([
      'inv-1',
      'ord-1',
      'PENDING',
      1,
    ]);
  });

  it.each([0, 100_000_000, 1.5])('rechaza el número %p', (number) => {
    expect(() => Invoice.fromDraft(draftInvoice(order), 'x', number)).toThrow(InvalidInvoiceError);
  });

  it('cuenta los intentos fallidos sin dejar de estar PENDING', () => {
    const invoice = fresh();
    invoice.recordFailedAttempt('0109 servicio no disponible');
    invoice.recordFailedAttempt('tiempo agotado');
    expect(invoice.toPrimitives()).toMatchObject({
      status: 'PENDING',
      attempts: 2,
      lastError: 'tiempo agotado',
    });
  });

  it('al aceptarse guarda el CDR y borra el último error', () => {
    const invoice = fresh();
    invoice.recordFailedAttempt('caído');
    invoice.accept({ code: '0', message: 'aceptada', xml: '<Invoice/>', cdrXml: '<CDR/>' });
    expect(invoice.toPrimitives()).toMatchObject({
      status: 'ACCEPTED',
      sunatCode: '0',
      cdrXml: '<CDR/>',
      lastError: null,
    });
  });

  it('al rechazarse guarda el motivo', () => {
    const invoice = fresh();
    invoice.reject({ code: '2005', message: 'no cuadra', xml: '<Invoice/>' });
    expect(invoice.toPrimitives()).toMatchObject({
      status: 'REJECTED',
      sunatCode: '2005',
      cdrXml: null,
    });
  });

  it('ACCEPTED y REJECTED son finales', () => {
    const accepted = fresh();
    accepted.accept({ code: '0', message: 'ok', xml: '', cdrXml: '' });
    expect(() => accepted.reject({ code: '2005', message: '', xml: '' })).toThrow(
      InvalidInvoiceTransitionError,
    );
    const rejected = fresh();
    rejected.reject({ code: '2005', message: '', xml: '' });
    expect(() => rejected.recordFailedAttempt('x')).toThrow(
      'No se puede reintentar una boleta REJECTED',
    );
  });

  it('toPrimitives y fromPrimitives no comparten las líneas', () => {
    const primitives = fresh().toPrimitives();
    const copy = Invoice.fromPrimitives(primitives);
    primitives.lines[0]!.description = 'cambiado';
    expect(copy.toPrimitives().lines[0]!.description).toBe('Audífonos');
  });
});

import { orderPaidBody } from '../../testing/fixtures.js';
import { InvalidMessageError, parseOrderPaid } from './order-paid.message.js';

describe('parseOrderPaid', () => {
  it('convierte el OrderPaid en el pedido a facturar', () => {
    expect(parseOrderPaid(orderPaidBody())).toEqual({
      eventId: 'evt-1',
      orderId: 'ord-1',
      currency: 'USD',
      lines: [
        { description: 'Audífonos', quantity: 1, unitPriceCents: 5999 },
        { description: 'Cable', quantity: 2, unitPriceCents: 1299 },
      ],
    });
  });

  it('rechaza lo que no es JSON', () => {
    expect(() => parseOrderPaid('hola')).toThrow(new InvalidMessageError('El mensaje no es JSON'));
  });

  it.each([
    ['otro tipo de evento', { type: 'OrderShipped' }],
    ['un OrderPaid sin líneas (anterior al paso 47)', { lines: undefined }],
    ['líneas vacías', { lines: [] }],
    ['una cantidad inválida', { lines: [{ name: 'x', quantity: 0, unitPriceCents: 1 }] }],
  ])('rechaza %s', (_, detail) => {
    expect(() => parseOrderPaid(orderPaidBody(detail))).toThrow(InvalidMessageError);
  });

  it('rechaza eventos de otro origen', () => {
    const body = JSON.stringify({ ...JSON.parse(orderPaidBody()), source: 'otro' });
    expect(() => parseOrderPaid(body)).toThrow(/source/);
  });
});

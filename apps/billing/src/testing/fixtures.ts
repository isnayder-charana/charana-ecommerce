/** El cuerpo de un mensaje SQS con un OrderPaid, como lo entrega EventBridge (para los tests). */
export const orderPaidBody = (detail: Record<string, unknown> = {}) =>
  JSON.stringify({
    source: 'charanatech.orders',
    'detail-type': 'OrderPaid',
    detail: {
      id: 'evt-1',
      type: 'OrderPaid',
      orderId: 'ord-1',
      customerId: 'c-1',
      status: 'PAID',
      total: { cents: 8597, currency: 'USD' },
      lines: [
        {
          productId: 'p-1',
          sku: 'CT-AUD-001',
          name: 'Audífonos',
          quantity: 1,
          unitPriceCents: 5999,
        },
        { productId: 'p-2', sku: 'CT-CAB-001', name: 'Cable', quantity: 2, unitPriceCents: 1299 },
      ],
      ...detail,
    },
  });

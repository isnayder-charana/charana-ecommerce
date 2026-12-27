import type { SQSRecord } from 'aws-lambda';
import type { BillPaidOrderUseCase } from '../../application/bill-paid-order.use-case.js';
import type { SendInvoiceResult } from '../../application/send-invoice.use-case.js';
import { createBillingSqsHandler, retryDelaySeconds } from './billing-sqs.handler.js';
import { orderPaidBody } from '../../testing/fixtures.js';

const record = (id: string, body: string, attempt = 1): SQSRecord =>
  ({
    messageId: id,
    receiptHandle: `rh-${id}`,
    body,
    attributes: { ApproximateReceiveCount: String(attempt) },
  }) as unknown as SQSRecord;

const result = (overrides: Partial<SendInvoiceResult> = {}): SendInvoiceResult => ({
  documentId: 'B001-00000001',
  status: 'ACCEPTED',
  retry: false,
  detail: '0 aceptada',
  ...overrides,
});

function setup(outcome: (orderId: string) => Promise<SendInvoiceResult>, delayFails = false) {
  const logs: string[] = [];
  const delays: [string, number][] = [];
  const handler = createBillingSqsHandler({
    bill: { execute: (order) => outcome(order.orderId) } as BillPaidOrderUseCase,
    visibility: {
      delay: async (receiptHandle, seconds) => {
        if (delayFails) throw new Error('SQS no responde');
        delays.push([receiptHandle, seconds]);
      },
    },
    logger: { info: (m) => logs.push(`INFO ${m}`), error: (m) => logs.push(`ERROR ${m}`) },
  });
  return { handler, logs, delays };
}

describe('retryDelaySeconds', () => {
  it('triplica la espera en cada intento, hasta 15 minutos', () => {
    expect([1, 2, 3, 4, 5, 6, 7].map(retryDelaySeconds)).toEqual([10, 30, 90, 270, 810, 900, 900]);
  });
});

describe('createBillingSqsHandler', () => {
  it('aceptada o rechazada: el mensaje se borra', async () => {
    const { handler, logs, delays } = setup(async (orderId) =>
      result(orderId === 'ord-2' ? { status: 'REJECTED', detail: '2005 no cuadra' } : {}),
    );
    const response = await handler({
      Records: [record('m1', orderPaidBody()), record('m2', orderPaidBody({ orderId: 'ord-2' }))],
    });
    expect(response.batchItemFailures).toEqual([]);
    expect(delays).toEqual([]);
    expect(logs).toEqual([
      'INFO B001-00000001 del pedido ord-1 (intento 1): ACCEPTED · 0 aceptada',
      'INFO B001-00000001 del pedido ord-2 (intento 1): REJECTED · 2005 no cuadra',
    ]);
  });

  it('SUNAT caído: falla y se esconde con backoff según el intento', async () => {
    const { handler, delays, logs } = setup(async () =>
      result({ status: 'PENDING', retry: true, detail: '0109' }),
    );
    const response = await handler({ Records: [record('m1', orderPaidBody(), 3)] });
    expect(response.batchItemFailures).toEqual([{ itemIdentifier: 'm1' }]);
    expect(delays).toEqual([['rh-m1', 90]]);
    expect(logs).toContain('INFO   próximo intento en 90 s');
  });

  it('un mensaje inválido falla sin backoff (irá a la DLQ)', async () => {
    const { handler, delays, logs } = setup(async () => result());
    const response = await handler({ Records: [record('m1', 'hola')] });
    expect(response.batchItemFailures).toEqual([{ itemIdentifier: 'm1' }]);
    expect(delays).toEqual([]);
    expect(logs[0]).toMatch(/^ERROR Mensaje m1 inválido \(intento 1\)/);
  });

  it('un error inesperado (base caída) también se reintenta con backoff', async () => {
    const { handler, delays } = setup(async () => {
      throw new Error('sin conexión a PostgreSQL');
    });
    const response = await handler({ Records: [record('m1', orderPaidBody(), 2)] });
    expect(response.batchItemFailures).toEqual([{ itemIdentifier: 'm1' }]);
    expect(delays).toEqual([['rh-m1', 30]]);
  });

  it('si no puede programar la espera, igual marca el fallo', async () => {
    const { handler, logs } = setup(async () => result({ retry: true, status: 'PENDING' }), true);
    const response = await handler({ Records: [record('m1', orderPaidBody())] });
    expect(response.batchItemFailures).toHaveLength(1);
    expect(logs).toContain('ERROR   no se pudo programar la espera: SQS no responde');
  });

  it('procesa cada mensaje del lote por separado', async () => {
    const { handler } = setup(async (orderId) =>
      orderId === 'ord-2' ? result({ retry: true, status: 'PENDING' }) : result(),
    );
    const response = await handler({
      Records: [
        record('m1', orderPaidBody()),
        record('m2', orderPaidBody({ orderId: 'ord-2' })),
        record('m3', orderPaidBody({ orderId: 'ord-3' })),
      ],
    });
    expect(response.batchItemFailures).toEqual([{ itemIdentifier: 'm2' }]);
  });

  it('sin ApproximateReceiveCount cuenta como primer intento', async () => {
    const { handler, delays } = setup(async () => result({ retry: true, status: 'PENDING' }));
    await handler({
      Records: [{ ...record('m1', orderPaidBody()), attributes: {} } as unknown as SQSRecord],
    });
    expect(delays).toEqual([['rh-m1', 10]]);
  });
});

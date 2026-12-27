import type { APIGatewayProxyEventV2 } from 'aws-lambda';
import type { InvoiceView } from '../../application/get-invoice.use-case.js';
import { createInvoicesHttpHandler } from './invoices.http-handler.js';

const event = (method: string, rawPath: string) =>
  ({ rawPath, requestContext: { http: { method } } }) as unknown as APIGatewayProxyEventV2;

const view = { documentId: 'B001-00000001', orderId: 'ord-1', status: 'ACCEPTED' } as InvoiceView;

function setup(byOrderId: (id: string) => Promise<InvoiceView | null>) {
  const errors: string[] = [];
  const handler = createInvoicesHttpHandler({
    getInvoice: { byOrderId },
    logger: { error: (m) => errors.push(m) },
  });
  return { handler, errors };
}

describe('GET /invoices/{orderId}', () => {
  it('200 con la boleta en JSON', async () => {
    const asked: string[] = [];
    const { handler } = setup(async (id) => {
      asked.push(id);
      return view;
    });

    const result = await handler(event('GET', '/invoices/ord-1'));

    expect(result.statusCode).toBe(200);
    expect(result.headers).toMatchObject({ 'content-type': 'application/json; charset=utf-8' });
    expect(JSON.parse(result.body ?? '')).toEqual(view);
    expect(asked).toEqual(['ord-1']);
  });

  it('404 si el pedido todavía no tiene boleta', async () => {
    const { handler } = setup(async () => null);
    const result = await handler(event('GET', '/invoices/ord-1/'));
    expect(result.statusCode).toBe(404);
    expect(JSON.parse(result.body ?? '')).toMatchObject({ code: 'INVOICE_NOT_FOUND' });
  });

  it.each([
    '/',
    '/invoices',
    '/invoices/',
    '/invoices/../secretos',
    '/invoices/a%20b',
    `/invoices/${'a'.repeat(65)}`,
    '/invoices/ord-1/xml',
  ])('404 para una ruta desconocida o un id raro: %s', async (path) => {
    const { handler } = setup(async () => view);
    const result = await handler(event('GET', path));
    expect(result.statusCode).toBe(404);
    expect(JSON.parse(result.body ?? '')).toMatchObject({ code: 'NOT_FOUND' });
  });

  it('405 si no es GET', async () => {
    const { handler } = setup(async () => view);
    const result = await handler(event('DELETE', '/invoices/ord-1'));
    expect(result.statusCode).toBe(405);
    expect(result.headers).toMatchObject({ Allow: 'GET' });
  });

  it('500 sin detalles si falla la base (el detalle va al log)', async () => {
    const { handler, errors } = setup(async () => {
      throw new Error('connect ECONNREFUSED 127.0.0.1:5432');
    });

    const result = await handler(event('GET', '/invoices/ord-1'));

    expect(result.statusCode).toBe(500);
    expect(result.body).not.toContain('5432');
    expect(errors).toEqual([expect.stringContaining('ECONNREFUSED')]);
  });
});

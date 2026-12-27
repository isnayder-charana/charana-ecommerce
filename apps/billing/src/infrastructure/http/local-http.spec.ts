import type { AddressInfo } from 'node:net';
import type { APIGatewayProxyEventV2 } from 'aws-lambda';
import { startLocalHttp } from './local-http.js';

async function serve(
  handler: (e: APIGatewayProxyEventV2) => Promise<{ statusCode: number; body: string }>,
) {
  const errors: string[] = [];
  const server = await startLocalHttp(handler, 0, (m) => errors.push(m));
  const { port } = server.address() as AddressInfo;
  return { server, errors, base: `http://127.0.0.1:${port}` };
}

describe('startLocalHttp (lo que haría API Gateway)', () => {
  it('convierte la petición en un evento 2.0 y escribe la respuesta del manejador', async () => {
    const events: APIGatewayProxyEventV2[] = [];
    const { server, base } = await serve(async (e) => {
      events.push(e);
      return { statusCode: 201, body: 'hola' };
    });
    try {
      const res = await fetch(`${base}/invoices/ord-1?x=1`, { headers: { 'X-Prueba': 'si' } });

      expect(res.status).toBe(201);
      expect(await res.text()).toBe('hola');
      expect(events[0]).toMatchObject({
        version: '2.0',
        rawPath: '/invoices/ord-1',
        rawQueryString: 'x=1',
        queryStringParameters: { x: '1' },
        headers: { 'x-prueba': 'si' },
        requestContext: { http: { method: 'GET', path: '/invoices/ord-1' } },
      });
    } finally {
      server.close();
    }
  });

  it('500 si el manejador lanza (y lo registra)', async () => {
    const { server, base, errors } = await serve(async () => {
      throw new Error('boom');
    });
    try {
      const res = await fetch(`${base}/invoices/ord-1`);
      expect(res.status).toBe(500);
      expect(errors).toEqual([expect.stringContaining('boom')]);
    } finally {
      server.close();
    }
  });

  it('falla al arrancar si el puerto está ocupado', async () => {
    const { server } = await serve(async () => ({ statusCode: 200, body: '' }));
    const { port } = server.address() as AddressInfo;
    try {
      await expect(
        startLocalHttp(
          async () => ({}),
          port,
          () => {},
        ),
      ).rejects.toThrow(/EADDRINUSE/);
    } finally {
      server.close();
    }
  });
});

import type { APIGatewayProxyEventV2, APIGatewayProxyStructuredResultV2 } from 'aws-lambda';
import type { GetInvoiceUseCase } from '../../application/get-invoice.use-case.js';

/**
 * ADAPTADOR DE ENTRADA HTTP con la forma de API Gateway (HTTP API, payload 2.0):
 * recibe un APIGatewayProxyEventV2 y devuelve { statusCode, headers, body }.
 * En AWS lo llamaría API Gateway; en tu PC, el servidor de local-http.ts.
 *
 *   GET /invoices/{orderId}  → 200 con la boleta (JSON, con el XML y el CDR)
 *                            → 404 si ese pedido todavía no tiene boleta
 *
 * No revisa de quién es el pedido: lo llama el servidor de la tienda DESPUÉS de
 * que la API confirmó que el pedido es de quien pregunta (ver apps/web). En AWS
 * esta ruta iría con autorización IAM, nunca abierta a internet.
 */
const ROUTE = /^\/invoices\/([A-Za-z0-9-]{1,64})\/?$/;

export interface HttpLogger {
  error(message: string): void;
}

export function createInvoicesHttpHandler(deps: {
  getInvoice: Pick<GetInvoiceUseCase, 'byOrderId'>;
  logger: HttpLogger;
}) {
  return async (event: APIGatewayProxyEventV2): Promise<APIGatewayProxyStructuredResultV2> => {
    const method = event.requestContext.http.method;
    const match = ROUTE.exec(event.rawPath);
    if (!match) return json(404, { code: 'NOT_FOUND', message: 'Ruta desconocida' });
    if (method !== 'GET') {
      return json(405, { code: 'METHOD_NOT_ALLOWED', message: 'Solo GET' }, { Allow: 'GET' });
    }

    const orderId = match[1] as string;
    try {
      const invoice = await deps.getInvoice.byOrderId(orderId);
      if (!invoice) {
        return json(404, {
          code: 'INVOICE_NOT_FOUND',
          message: 'Este pedido todavía no tiene boleta',
        });
      }
      return json(200, invoice);
    } catch (error) {
      // El detalle (por ejemplo, "no conecta con PostgreSQL") queda en el log, no en la respuesta.
      deps.logger.error(`GET /invoices/${orderId} falló: ${String(error)}`);
      return json(500, { code: 'INTERNAL', message: 'No se pudo leer la boleta' });
    }
  };
}

function json(
  statusCode: number,
  body: unknown,
  extra: Record<string, string> = {},
): APIGatewayProxyStructuredResultV2 {
  return {
    statusCode,
    headers: { 'content-type': 'application/json; charset=utf-8', ...extra },
    body: JSON.stringify(body),
  };
}

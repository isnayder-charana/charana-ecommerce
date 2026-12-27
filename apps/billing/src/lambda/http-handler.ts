import type { APIGatewayProxyEventV2 } from 'aws-lambda';
import { buildBilling } from '../infrastructure/container.js';
import { loadEnv } from '../infrastructure/env.js';
import { createInvoicesHttpHandler } from '../infrastructure/http/invoices.http-handler.js';

/**
 * Cómo correría GET /invoices/{orderId} en AWS: una Lambda detrás de API Gateway
 * (HTTP API, payload 2.0, ruta con autorización IAM). NO se despliega, igual que
 * handler.ts: existe para mostrar que el mismo manejador sirve en los dos lados.
 */
const { getInvoice } = buildBilling(loadEnv(process.env));
const http = createInvoicesHttpHandler({ getInvoice, logger: console });

export const handler = (event: APIGatewayProxyEventV2) => http(event);

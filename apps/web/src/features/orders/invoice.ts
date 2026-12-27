import { z } from 'zod';
import { apiRequest } from '@/lib/api-client';
import { type Order, orderSchema } from './order';

/**
 * Boleta electrónica del pedido (pasos 44-48). SOLO EN LOCAL: el microservicio
 * de facturación no se despliega, así que en Vercel no existe BILLING_URL y la
 * tarjeta no aparece.
 */

export const INVOICE_STATUSES = ['PENDING', 'ACCEPTED', 'REJECTED'] as const;
export type InvoiceStatus = (typeof INVOICE_STATUSES)[number];

/** La respuesta de billing: GET /invoices/{orderId} (InvoiceView en apps/billing). */
export const invoiceSchema = z.object({
  documentId: z.string(),
  orderId: z.string(),
  status: z.enum(INVOICE_STATUSES),
  issuedAt: z.string(),
  currency: z.string(),
  totals: z.object({
    lineExtensionCents: z.number().int(),
    taxCents: z.number().int(),
    payableCents: z.number().int(),
  }),
  attempts: z.number().int(),
  sunat: z.object({ code: z.string(), message: z.string() }).nullable(),
  xml: z.string().nullable(),
  cdrXml: z.string().nullable(),
});
export type Invoice = z.infer<typeof invoiceSchema>;

export type InvoiceLookup =
  /** No hay BILLING_URL (por ejemplo, en Vercel): no se muestra nada. */
  | { kind: 'disabled' }
  /** Pagado, pero el worker todavía no emitió la boleta. */
  | { kind: 'none' }
  | { kind: 'invoice'; invoice: Invoice }
  /** billing apagado o respondió algo inesperado. */
  | { kind: 'error' };

export const INVOICE_STATUS_LABELS: Record<InvoiceStatus, string> = {
  PENDING: 'Enviando a SUNAT',
  ACCEPTED: 'Aceptada (SUNAT simulado)',
  REJECTED: 'Rechazada por SUNAT',
};

/** Solo un pedido que se pagó tiene boleta (aunque después se haya cancelado). */
export function wasPaid(order: Pick<Order, 'history'>): boolean {
  return order.history.some((step) => step.status === 'PAID');
}

/** Se pregunta otra vez mientras la boleta puede cambiar: aún no existe o sigue PENDING. */
export function invoiceRefreshInterval(
  lookup: InvoiceLookup | undefined,
  checks: number,
): number | false {
  if (checks >= MAX_INVOICE_CHECKS) return false;
  if (lookup?.kind === 'none') return INVOICE_CHECK_MS;
  if (lookup?.kind === 'invoice' && lookup.invoice.status === 'PENDING') return INVOICE_CHECK_MS;
  return false;
}
export const INVOICE_CHECK_MS = 3000;
/** Los reintentos de billing llegan a esperar minutos (paso 47): tras ~1 minuto se deja de preguntar. */
export const MAX_INVOICE_CHECKS = 20;

const ORDER_ID = /^[A-Za-z0-9-]{1,64}$/;

/**
 * Lo que hace la Server Action (en el servidor de Next):
 *  1. Pregunta a la API por el pedido CON el token de quien mira. La API responde
 *     404 si el pedido no es suyo: así billing nunca enseña la boleta de otro.
 *  2. Pide la boleta a billing, que solo escucha en tu PC.
 */
export async function lookupInvoice({
  billingUrl,
  token,
  orderId,
  timeoutMs = 3000,
}: {
  billingUrl: string | undefined;
  token: string;
  orderId: string;
  timeoutMs?: number;
}): Promise<InvoiceLookup> {
  if (!billingUrl) return { kind: 'disabled' };
  if (!ORDER_ID.test(orderId) || token.length === 0 || token.length > 8192) {
    return { kind: 'error' };
  }

  try {
    await apiRequest(`/orders/${orderId}`, orderSchema, { token });
  } catch {
    return { kind: 'error' };
  }

  try {
    const response = await fetch(`${billingUrl.replace(/\/$/, '')}/invoices/${orderId}`, {
      headers: { Accept: 'application/json' },
      signal: AbortSignal.timeout(timeoutMs),
      cache: 'no-store',
    });
    if (response.status === 404) return { kind: 'none' };
    if (!response.ok) return { kind: 'error' };
    const invoice = invoiceSchema.safeParse(await response.json());
    return invoice.success ? { kind: 'invoice', invoice: invoice.data } : { kind: 'error' };
  } catch {
    return { kind: 'error' };
  }
}

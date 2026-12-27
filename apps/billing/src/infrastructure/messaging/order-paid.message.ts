import { z } from 'zod';
import type { PaidOrder } from '../../application/issue-invoice.use-case.js';

/**
 * El CONTRATO con la API: el `detail` del evento OrderPaid que publica en
 * EventBridge (OrderEvent en apps/api), con las líneas que agregó el paso 47.
 * Billing solo lee lo que necesita; el resto de campos se ignora.
 */
const orderPaidSchema = z.object({
  id: z.string().min(1),
  type: z.literal('OrderPaid'),
  orderId: z.string().min(1),
  total: z.object({ cents: z.number().int(), currency: z.string().length(3) }),
  lines: z
    .array(
      z.object({
        name: z.string().min(1),
        quantity: z.number().int().positive(),
        unitPriceCents: z.number().int().nonnegative(),
      }),
    )
    .min(1),
});

const envelopeSchema = z.object({
  source: z.literal('charanatech.orders'),
  detail: orderPaidSchema,
});

/** Un mensaje que nunca se podrá procesar, por más que se reintente. */
export class InvalidMessageError extends Error {
  override readonly name = 'InvalidMessageError';
}

/** Cuerpo del mensaje SQS (el "sobre" de EventBridge) → el pedido a facturar. */
export function parseOrderPaid(body: string): PaidOrder & { eventId: string } {
  let json: unknown;
  try {
    json = JSON.parse(body);
  } catch {
    throw new InvalidMessageError('El mensaje no es JSON');
  }
  const result = envelopeSchema.safeParse(json);
  if (!result.success) {
    const problems = result.error.issues.map((i) => `${i.path.join('.')}: ${i.message}`).join('; ');
    throw new InvalidMessageError(`No es un OrderPaid con líneas: ${problems}`);
  }
  const { id, orderId, total, lines } = result.data.detail;
  return {
    eventId: id,
    orderId,
    currency: total.currency,
    lines: lines.map((l) => ({
      description: l.name,
      quantity: l.quantity,
      unitPriceCents: l.unitPriceCents,
    })),
  };
}

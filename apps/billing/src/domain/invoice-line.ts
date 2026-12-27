import { InvalidInvoiceError } from './errors.js';

/** El IGV en Perú: 18 %. Los precios de la tienda ya lo incluyen. */
export const IGV_RATE = 0.18;

export interface InvoiceLineInput {
  description: string;
  quantity: number;
  /** Precio unitario CON IGV, en centavos (el que ve el cliente). */
  unitPriceCents: number;
}

export interface InvoiceLinePrimitives extends InvoiceLineInput {
  /** quantity × unitPriceCents: lo que paga el cliente por la línea. */
  totalCents: number;
  /** Valor de venta: el total SIN IGV. */
  lineExtensionCents: number;
  /** IGV de la línea = total - valor de venta (así la suma siempre cuadra). */
  taxCents: number;
}

/**
 * Una línea de la boleta. Parte del precio con IGV y lo separa:
 *   total 118.00 → valor de venta round(118.00 / 1.18) = 100.00 → IGV 18.00
 * El IGV se calcula como resta y no como 18 % del valor de venta: así
 * valor de venta + IGV es EXACTAMENTE lo que pagó el cliente.
 */
export function createInvoiceLine({
  description,
  quantity,
  unitPriceCents,
}: InvoiceLineInput): InvoiceLinePrimitives {
  const text = description.trim();
  if (text.length === 0 || text.length > 250) {
    throw new InvalidInvoiceError('la descripción debe tener entre 1 y 250 caracteres');
  }
  if (!Number.isInteger(quantity) || quantity <= 0) {
    throw new InvalidInvoiceError('la cantidad debe ser un entero mayor que 0');
  }
  if (!Number.isInteger(unitPriceCents) || unitPriceCents < 0) {
    throw new InvalidInvoiceError('el precio debe ser un entero de centavos, no negativo');
  }
  const totalCents = quantity * unitPriceCents;
  const lineExtensionCents = Math.round(totalCents / (1 + IGV_RATE));
  return {
    description: text,
    quantity,
    unitPriceCents,
    totalCents,
    lineExtensionCents,
    taxCents: totalCents - lineExtensionCents,
  };
}

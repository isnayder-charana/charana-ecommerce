import type { Invoice, InvoiceDraft } from '../domain/invoice.js';

/**
 * PUERTO: dónde viven las boletas.
 *
 * `createNumbered` es la operación delicada: toma el siguiente número de la serie
 * y crea la boleta en UNA transacción. Así, dos procesos a la vez nunca reciben
 * el mismo número, y si algo falla el número no se pierde (no quedan huecos).
 */
export interface InvoiceRepository {
  findByOrderId(orderId: string): Promise<Invoice | null>;
  /** Lanza InvoiceAlreadyExistsError si el pedido ya tiene boleta. */
  createNumbered(draft: InvoiceDraft): Promise<Invoice>;
  /** Guarda cambios de estado. Lanza InvoiceConcurrencyError si otro la cambió antes. */
  save(invoice: Invoice): Promise<void>;
}

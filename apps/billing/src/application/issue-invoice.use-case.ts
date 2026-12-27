import { InvoiceAlreadyExistsError } from '../domain/errors.js';
import { draftInvoice, type Invoice } from '../domain/invoice.js';
import type { InvoiceLineInput } from '../domain/invoice-line.js';
import type { InvoiceRepository } from './invoice.repository.js';

/** La "foto" del pedido pagado que necesita la boleta (llegará en el evento OrderPaid, paso 47). */
export interface PaidOrder {
  orderId: string;
  currency: string;
  lines: InvoiceLineInput[];
}

/**
 * Emite la boleta de un pedido, una sola vez. Es IDEMPOTENTE: si el mismo
 * pedido llega dos veces (SQS entrega "al menos una vez"), devuelve la boleta
 * que ya existe en vez de crear otra.
 */
export class IssueInvoiceUseCase {
  constructor(
    private readonly invoices: InvoiceRepository,
    private readonly now: () => Date = () => new Date(),
  ) {}

  async execute(order: PaidOrder): Promise<{ invoice: Invoice; created: boolean }> {
    const existing = await this.invoices.findByOrderId(order.orderId);
    if (existing) return { invoice: existing, created: false };

    const draft = draftInvoice({ ...order, issuedAt: this.now() });
    try {
      return { invoice: await this.invoices.createNumbered(draft), created: true };
    } catch (error) {
      // Carrera: otro proceso la creó entre nuestro findByOrderId y el INSERT.
      // La base (UNIQUE order_id) lo frenó; devolvemos la que ganó.
      if (!(error instanceof InvoiceAlreadyExistsError)) throw error;
      const winner = await this.invoices.findByOrderId(order.orderId);
      if (!winner) throw error;
      return { invoice: winner, created: false };
    }
  }
}

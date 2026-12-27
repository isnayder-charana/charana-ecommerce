import { randomUUID } from 'node:crypto';
import type { InvoiceRepository } from '../../application/invoice.repository.js';
import { InvoiceAlreadyExistsError, InvoiceConcurrencyError } from '../../domain/errors.js';
import { Invoice, type InvoiceDraft, type InvoicePrimitives } from '../../domain/invoice.js';

/** ADAPTADOR para los tests unitarios: las mismas reglas que PostgreSQL, en un Map. */
export class InMemoryInvoiceRepository implements InvoiceRepository {
  private readonly rows = new Map<string, InvoicePrimitives>();
  private readonly lastNumbers = new Map<string, number>();

  async findByOrderId(orderId: string): Promise<Invoice | null> {
    const row = [...this.rows.values()].find((r) => r.orderId === orderId);
    return row ? Invoice.fromPrimitives(row) : null;
  }

  async createNumbered(draft: InvoiceDraft): Promise<Invoice> {
    if ([...this.rows.values()].some((r) => r.orderId === draft.orderId)) {
      throw new InvoiceAlreadyExistsError(draft.orderId);
    }
    const number = (this.lastNumbers.get(draft.series) ?? 0) + 1;
    this.lastNumbers.set(draft.series, number);
    const invoice = Invoice.fromDraft(draft, randomUUID(), number);
    this.rows.set(invoice.id, invoice.toPrimitives());
    return invoice;
  }

  async save(invoice: Invoice): Promise<void> {
    const current = this.rows.get(invoice.id);
    if (!current || current.version !== invoice.version)
      throw new InvoiceConcurrencyError(invoice.id);
    this.rows.set(invoice.id, { ...invoice.toPrimitives(), version: invoice.version + 1 });
  }

  /** Solo para los tests. */
  all(): InvoicePrimitives[] {
    return [...this.rows.values()];
  }
}

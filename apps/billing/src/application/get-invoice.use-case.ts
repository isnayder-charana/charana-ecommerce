import type { InvoicePrimitives, InvoiceStatus } from '../domain/invoice.js';
import type { InvoiceRepository } from './invoice.repository.js';

/** Lo que se muestra de una boleta: sus datos, lo que dijo SUNAT y los dos XML. */
export interface InvoiceView {
  documentId: string;
  orderId: string;
  status: InvoiceStatus;
  issuedAt: string;
  currency: string;
  lines: { description: string; quantity: number; totalCents: number }[];
  totals: { lineExtensionCents: number; taxCents: number; payableCents: number };
  attempts: number;
  /** null mientras SUNAT no responde. */
  sunat: { code: string; message: string } | null;
  /** Último error temporal (solo mientras sigue PENDING). */
  lastError: string | null;
  /** La boleta UBL que se envió. */
  xml: string | null;
  /** La constancia de recepción de SUNAT. null si SUNAT respondió 1033 ("ya registrada"). */
  cdrXml: string | null;
}

/** CASO DE USO (solo lectura): la boleta de un pedido, o null si todavía no se emitió. */
export class GetInvoiceUseCase {
  constructor(private readonly invoices: Pick<InvoiceRepository, 'findByOrderId'>) {}

  async byOrderId(orderId: string): Promise<InvoiceView | null> {
    const invoice = await this.invoices.findByOrderId(orderId);
    if (!invoice) return null;
    return toView(invoice.documentId, invoice.toPrimitives());
  }
}

function toView(documentId: string, s: InvoicePrimitives): InvoiceView {
  return {
    documentId,
    orderId: s.orderId,
    status: s.status,
    issuedAt: s.issuedAt.toISOString(),
    currency: s.currency,
    lines: s.lines.map((l) => ({
      description: l.description,
      quantity: l.quantity,
      totalCents: l.totalCents,
    })),
    totals: {
      lineExtensionCents: s.lineExtensionCents,
      taxCents: s.taxCents,
      payableCents: s.payableCents,
    },
    attempts: s.attempts,
    sunat: s.sunatCode === null ? null : { code: s.sunatCode, message: s.sunatMessage ?? '' },
    lastError: s.status === 'PENDING' ? s.lastError : null,
    xml: s.xml,
    cdrXml: s.cdrXml,
  };
}

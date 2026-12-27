import { randomUUID } from 'node:crypto';
import type { InvoiceRepository } from '../../application/invoice.repository.js';
import { InvoiceAlreadyExistsError, InvoiceConcurrencyError } from '../../domain/errors.js';
import { Invoice, type InvoiceDraft, type InvoiceStatus } from '../../domain/invoice.js';
import type { InvoiceLinePrimitives } from '../../domain/invoice-line.js';
import { Prisma } from '../../generated/prisma/client.js';
import type { PrismaClient } from './prisma.js';

type Row = Prisma.InvoiceGetPayload<object>;

const toDomain = (row: Row): Invoice =>
  Invoice.fromPrimitives({
    id: row.id,
    orderId: row.orderId,
    series: row.series,
    number: row.number,
    currency: row.currency,
    lines: row.lines as unknown as InvoiceLinePrimitives[],
    lineExtensionCents: row.lineExtensionCents,
    taxCents: row.taxCents,
    payableCents: row.payableCents,
    status: row.status as InvoiceStatus,
    issuedAt: row.issuedAt,
    attempts: row.attempts,
    lastError: row.lastError,
    sunatCode: row.sunatCode,
    sunatMessage: row.sunatMessage,
    xml: row.xml,
    cdrXml: row.cdrXml,
    version: row.version,
  });

/** ¿El error de Prisma es "ya existe una fila con ese valor único" en esa columna? */
const isUniqueViolation = (error: unknown, column: string) =>
  error instanceof Prisma.PrismaClientKnownRequestError &&
  error.code === 'P2002' &&
  JSON.stringify(error.meta ?? {}).includes(column);

/** ADAPTADOR: boletas en PostgreSQL con Prisma. */
export class PrismaInvoiceRepository implements InvoiceRepository {
  constructor(private readonly prisma: PrismaClient) {}

  async findByOrderId(orderId: string): Promise<Invoice | null> {
    const row = await this.prisma.invoice.findUnique({ where: { orderId } });
    return row ? toDomain(row) : null;
  }

  async createNumbered(draft: InvoiceDraft): Promise<Invoice> {
    try {
      return await this.prisma.$transaction(async (tx) => {
        // 1. El siguiente número. El UPDATE bloquea la fila de la serie hasta el
        //    final de la transacción: si otro proceso pide número a la vez, ESPERA.
        //    Si la serie no existe todavía, la crea con 1.
        const [next] = await tx.$queryRaw<{ last_number: number }[]>`
          INSERT INTO invoice_series (series, last_number) VALUES (${draft.series}, 1)
          ON CONFLICT (series) DO UPDATE SET last_number = invoice_series.last_number + 1
          RETURNING last_number`;
        if (!next) throw new Error(`No se pudo numerar la serie ${draft.series}`);
        const invoice = Invoice.fromDraft(draft, randomUUID(), next.last_number);
        const s = invoice.toPrimitives();

        // 2. La boleta. Si el pedido ya tenía una, UNIQUE(order_id) falla, la
        //    transacción entera se deshace, y el +1 de la serie también: sin huecos.
        await tx.invoice.create({
          data: {
            id: s.id,
            orderId: s.orderId,
            series: s.series,
            number: s.number,
            currency: s.currency,
            lines: s.lines as unknown as Prisma.InputJsonValue,
            lineExtensionCents: s.lineExtensionCents,
            taxCents: s.taxCents,
            payableCents: s.payableCents,
            status: s.status,
            issuedAt: s.issuedAt,
          },
        });
        return invoice;
      });
    } catch (error) {
      if (isUniqueViolation(error, 'order_id')) throw new InvoiceAlreadyExistsError(draft.orderId);
      throw error;
    }
  }

  async save(invoice: Invoice): Promise<void> {
    const s = invoice.toPrimitives();
    // Bloqueo optimista: solo actualiza si nadie la cambió desde que la leímos.
    const { count } = await this.prisma.invoice.updateMany({
      where: { id: s.id, version: s.version },
      data: {
        status: s.status,
        attempts: s.attempts,
        lastError: s.lastError,
        sunatCode: s.sunatCode,
        sunatMessage: s.sunatMessage,
        xml: s.xml,
        cdrXml: s.cdrXml,
        version: { increment: 1 },
      },
    });
    if (count === 0) throw new InvoiceConcurrencyError(s.id);
  }
}

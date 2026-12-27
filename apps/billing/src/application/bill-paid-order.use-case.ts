import type { IssueInvoiceUseCase, PaidOrder } from './issue-invoice.use-case.js';
import type { SendInvoiceResult, SendInvoiceUseCase } from './send-invoice.use-case.js';

/**
 * Lo que hace billing con cada pedido pagado: emitir la boleta (una sola vez)
 * y enviarla a SUNAT. Si el mismo pedido llega de nuevo, no se crea otra boleta
 * ni se reenvía una ya resuelta: los dos pasos son idempotentes.
 */
export class BillPaidOrderUseCase {
  constructor(
    private readonly issue: IssueInvoiceUseCase,
    private readonly send: SendInvoiceUseCase,
  ) {}

  async execute(order: PaidOrder): Promise<SendInvoiceResult> {
    await this.issue.execute(order);
    return this.send.execute(order.orderId);
  }
}

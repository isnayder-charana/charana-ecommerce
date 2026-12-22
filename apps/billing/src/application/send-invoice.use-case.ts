import type { InvoiceStatus } from '../domain/invoice.js';
import type { InvoiceRepository } from './invoice.repository.js';
import type { InvoiceXmlBuilder, Issuer, SunatGateway, SunatResult } from './ports.js';

export class InvoiceNotFoundError extends Error {
  override readonly name = 'InvoiceNotFoundError';
  constructor(orderId: string) {
    super(`El pedido ${orderId} no tiene boleta`);
  }
}

export interface SendInvoiceResult {
  documentId: string;
  status: InvoiceStatus;
  /** true = sigue PENDING y vale la pena volver a intentarlo más tarde. */
  retry: boolean;
  /** Lo que dijo SUNAT (o por qué no se pudo hablar con SUNAT). */
  detail: string;
}

/**
 * Envía a SUNAT la boleta de un pedido y anota la respuesta.
 * Si la boleta ya no está PENDING (otro intento ya la resolvió), no hace nada:
 * enviar dos veces la misma boleta aceptada solo daría "1033".
 */
export class SendInvoiceUseCase {
  constructor(
    private readonly invoices: InvoiceRepository,
    private readonly xml: InvoiceXmlBuilder,
    private readonly sunat: SunatGateway,
    private readonly issuer: Issuer,
  ) {}

  async execute(orderId: string): Promise<SendInvoiceResult> {
    const invoice = await this.invoices.findByOrderId(orderId);
    if (!invoice) throw new InvoiceNotFoundError(orderId);
    if (invoice.status !== 'PENDING') {
      return {
        documentId: invoice.documentId,
        status: invoice.status,
        retry: false,
        detail: 'ya resuelta',
      };
    }

    const xml = this.xml.build(invoice, this.issuer);
    const result: SunatResult = await this.sunat.sendBill(
      `${this.issuer.ruc}-03-${invoice.documentId}`,
      xml,
    );
    switch (result.outcome) {
      case 'accepted':
        invoice.accept({ code: result.code, message: result.message, xml, cdrXml: result.cdrXml });
        break;
      case 'rejected':
        invoice.reject({ code: result.code, message: result.message, xml });
        break;
      case 'retry':
        invoice.recordFailedAttempt(result.reason);
        break;
    }
    // Si otro proceso la cambió mientras tanto, save lanza InvoiceConcurrencyError
    // y el mensaje se reintenta (paso 47): en el siguiente intento ya no estará PENDING.
    await this.invoices.save(invoice);
    return {
      documentId: invoice.documentId,
      status: invoice.status,
      retry: result.outcome === 'retry',
      detail: result.outcome === 'retry' ? result.reason : `${result.code} ${result.message}`,
    };
  }
}

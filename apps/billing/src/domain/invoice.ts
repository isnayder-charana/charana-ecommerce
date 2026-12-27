import { InvalidInvoiceError, InvalidInvoiceTransitionError } from './errors.js';
import {
  createInvoiceLine,
  type InvoiceLineInput,
  type InvoiceLinePrimitives,
} from './invoice-line.js';

/**
 *   PENDING ──SUNAT acepta──▶ ACCEPTED
 *      │
 *      └──SUNAT rechaza──▶ REJECTED
 *
 * Mientras está PENDING se puede reintentar el envío (paso 47). ACCEPTED y
 * REJECTED son finales: una boleta rechazada no se corrige, se emite otra.
 */
export type InvoiceStatus = 'PENDING' | 'ACCEPTED' | 'REJECTED';

/** Las boletas de la tienda usan esta serie (B = boleta, como exige SUNAT). */
export const BOLETA_SERIES = 'B001';
const MAX_LINES = 100;

/** Lo que se sabe ANTES de tener número: el número lo asigna la base (ver InvoiceRepository). */
export interface InvoiceDraft {
  orderId: string;
  series: string;
  currency: string;
  lines: InvoiceLinePrimitives[];
  lineExtensionCents: number;
  taxCents: number;
  payableCents: number;
  issuedAt: Date;
}

export function draftInvoice(input: {
  orderId: string;
  currency: string;
  lines: InvoiceLineInput[];
  issuedAt: Date;
}): InvoiceDraft {
  if (input.orderId.trim().length === 0) throw new InvalidInvoiceError('falta el pedido');
  if (!/^[A-Z]{3}$/.test(input.currency)) throw new InvalidInvoiceError('moneda inválida');
  if (input.lines.length === 0)
    throw new InvalidInvoiceError('la boleta necesita al menos una línea');
  if (input.lines.length > MAX_LINES) throw new InvalidInvoiceError(`máximo ${MAX_LINES} líneas`);
  const lines = input.lines.map(createInvoiceLine);
  const sum = (pick: (l: InvoiceLinePrimitives) => number) =>
    lines.reduce((t, l) => t + pick(l), 0);
  return {
    orderId: input.orderId,
    series: BOLETA_SERIES,
    currency: input.currency,
    lines,
    lineExtensionCents: sum((l) => l.lineExtensionCents),
    taxCents: sum((l) => l.taxCents),
    payableCents: sum((l) => l.totalCents),
    issuedAt: input.issuedAt,
  };
}

export interface InvoicePrimitives extends InvoiceDraft {
  id: string;
  number: number;
  status: InvoiceStatus;
  attempts: number;
  lastError: string | null;
  sunatCode: string | null;
  sunatMessage: string | null;
  xml: string | null;
  cdrXml: string | null;
  version: number;
}

/** El agregado: una boleta con número, y lo que pasó al enviarla a SUNAT. */
export class Invoice {
  private constructor(private state: InvoicePrimitives) {}

  /** Recién numerada: todavía no se envió. */
  static fromDraft(draft: InvoiceDraft, id: string, number: number): Invoice {
    if (!Number.isInteger(number) || number < 1 || number > 99_999_999) {
      throw new InvalidInvoiceError('el número debe estar entre 1 y 99999999');
    }
    return new Invoice({
      ...draft,
      id,
      number,
      status: 'PENDING',
      attempts: 0,
      lastError: null,
      sunatCode: null,
      sunatMessage: null,
      xml: null,
      cdrXml: null,
      version: 1,
    });
  }

  static fromPrimitives(state: InvoicePrimitives): Invoice {
    return new Invoice({ ...state, lines: state.lines.map((l) => ({ ...l })) });
  }

  get id() {
    return this.state.id;
  }
  get orderId() {
    return this.state.orderId;
  }
  get status() {
    return this.state.status;
  }
  get version() {
    return this.state.version;
  }

  /** "B001-00000012": como se llama la boleta en el XML y ante SUNAT. */
  get documentId(): string {
    return `${this.state.series}-${String(this.state.number).padStart(8, '0')}`;
  }

  /**
   * SUNAT la aceptó. `cdrXml` es null cuando SUNAT dice "ya estaba registrada" (1033):
   * fue aceptada en un envío anterior cuya respuesta se perdió.
   */
  accept(response: { code: string; message: string; xml: string; cdrXml: string | null }): void {
    this.requirePending('aceptar');
    this.state = {
      ...this.state,
      status: 'ACCEPTED',
      sunatCode: response.code,
      sunatMessage: response.message,
      xml: response.xml,
      cdrXml: response.cdrXml,
      lastError: null,
    };
  }

  /** SUNAT la rechazó por su contenido: reenviarla igual no sirve. */
  reject(response: { code: string; message: string; xml: string }): void {
    this.requirePending('rechazar');
    this.state = {
      ...this.state,
      status: 'REJECTED',
      sunatCode: response.code,
      sunatMessage: response.message,
      xml: response.xml,
    };
  }

  /** Falló por algo temporal (SUNAT caído, tiempo agotado): sigue PENDING para reintentar. */
  recordFailedAttempt(error: string): void {
    this.requirePending('reintentar');
    this.state = { ...this.state, attempts: this.state.attempts + 1, lastError: error };
  }

  private requirePending(action: string): void {
    if (this.state.status !== 'PENDING') {
      throw new InvalidInvoiceTransitionError(
        `No se puede ${action} una boleta ${this.state.status}`,
      );
    }
  }

  toPrimitives(): InvoicePrimitives {
    return { ...this.state, lines: this.state.lines.map((l) => ({ ...l })) };
  }
}

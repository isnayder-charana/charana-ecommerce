/** Errores del dominio de facturación. */
export class InvalidInvoiceError extends Error {
  override readonly name = 'InvalidInvoiceError';
}

/** Se intentó un cambio de estado que no existe (por ejemplo, aceptar una boleta rechazada). */
export class InvalidInvoiceTransitionError extends Error {
  override readonly name = 'InvalidInvoiceTransitionError';
}

/** El pedido ya tiene boleta: la base rechazó la segunda (UNIQUE order_id). */
export class InvoiceAlreadyExistsError extends Error {
  override readonly name = 'InvoiceAlreadyExistsError';
  constructor(readonly orderId: string) {
    super(`El pedido ${orderId} ya tiene boleta`);
  }
}

/** Otro proceso modificó la boleta mientras tanto (bloqueo optimista). */
export class InvoiceConcurrencyError extends Error {
  override readonly name = 'InvoiceConcurrencyError';
  constructor(id: string) {
    super(`La boleta ${id} fue modificada por otra operación`);
  }
}

import type { SQSBatchResponse, SQSEvent } from 'aws-lambda';
import type { BillPaidOrderUseCase } from '../../application/bill-paid-order.use-case.js';
import { InvalidMessageError, parseOrderPaid } from './order-paid.message.js';

export interface Logger {
  info(message: string): void;
  error(message: string): void;
}

/** PUERTO: esconder un mensaje unos segundos más antes del próximo intento. */
export interface VisibilityDelayer {
  delay(receiptHandle: string, seconds: number): Promise<void>;
}

/**
 * Espera antes de cada reintento, creciente: 10 s, 30 s, 90 s, 270 s, 810 s…
 * (backoff exponencial, como máximo 15 min). Si SUNAT está caído, no tiene
 * sentido insistir cada segundo: cada intento espera el triple que el anterior.
 */
export function retryDelaySeconds(attempt: number): number {
  return Math.min(900, 10 * 3 ** (attempt - 1));
}

/**
 * El manejador de Lambda para la cola charanatech-billing. Por cada mensaje:
 *
 *   - mensaje inválido          → falla (tras 5 intentos va a la DLQ para revisarlo)
 *   - aceptada o rechazada      → listo: SQS lo borra
 *   - SUNAT caído / error       → falla, y se esconde con backoff antes de reintentar
 *
 * Devuelve solo los que fallaron (`batchItemFailures`, "partial batch response"),
 * igual que los workers del paso 23.
 */
export function createBillingSqsHandler(deps: {
  bill: BillPaidOrderUseCase;
  visibility: VisibilityDelayer;
  logger: Logger;
}): (event: SQSEvent) => Promise<SQSBatchResponse> {
  const { bill, visibility, logger } = deps;

  const retryLater = async (receiptHandle: string, attempt: number) => {
    const seconds = retryDelaySeconds(attempt);
    try {
      await visibility.delay(receiptHandle, seconds);
      logger.info(`  próximo intento en ${seconds} s`);
    } catch (error) {
      // Sin el cambio, el mensaje vuelve igual tras el VisibilityTimeout de la cola (30 s).
      logger.error(`  no se pudo programar la espera: ${(error as Error).message}`);
    }
  };

  return async ({ Records }) => {
    const batchItemFailures: SQSBatchResponse['batchItemFailures'] = [];

    for (const record of Records) {
      const attempt = Number(record.attributes.ApproximateReceiveCount) || 1;
      const fail = () => batchItemFailures.push({ itemIdentifier: record.messageId });
      try {
        const order = parseOrderPaid(record.body);
        const result = await bill.execute(order);
        const label = `${result.documentId} del pedido ${order.orderId} (intento ${attempt})`;
        if (result.retry) {
          logger.error(`${label}: SUNAT no respondió bien, se reintentará · ${result.detail}`);
          fail();
          await retryLater(record.receiptHandle, attempt);
        } else {
          logger.info(`${label}: ${result.status} · ${result.detail}`);
        }
      } catch (error) {
        if (error instanceof InvalidMessageError) {
          logger.error(
            `Mensaje ${record.messageId} inválido (intento ${attempt}): ${error.message}`,
          );
          fail();
          continue;
        }
        // Base de datos caída, conflicto de concurrencia...: también se reintenta.
        logger.error(
          `Mensaje ${record.messageId} falló (intento ${attempt}): ${(error as Error).message}`,
        );
        fail();
        await retryLater(record.receiptHandle, attempt);
      }
    }
    return { batchItemFailures };
  };
}

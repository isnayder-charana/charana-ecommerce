import {
  ChangeMessageVisibilityCommand,
  DeleteMessageBatchCommand,
  type Message,
  ReceiveMessageCommand,
  type SQSClient,
} from '@aws-sdk/client-sqs';
import type { SQSBatchResponse, SQSEvent, SQSRecord } from 'aws-lambda';
import type { Logger, VisibilityDelayer } from './billing-sqs.handler.js';

/** ADAPTADOR: el backoff con ChangeMessageVisibility (sirve igual en Lambda y en tu PC). */
export class SqsVisibilityDelayer implements VisibilityDelayer {
  constructor(
    private readonly sqs: Pick<SQSClient, 'send'>,
    private readonly queueUrl: string,
  ) {}

  async delay(receiptHandle: string, seconds: number): Promise<void> {
    await this.sqs.send(
      new ChangeMessageVisibilityCommand({
        QueueUrl: this.queueUrl,
        ReceiptHandle: receiptHandle,
        VisibilityTimeout: seconds,
      }),
    );
  }
}

/**
 * Hace en tu PC lo que en AWS hace Lambda (el "event source mapping"): pide
 * mensajes, se los pasa al manejador y borra los que salieron bien. Es el mismo
 * corredor de apps/workers (paso 23); billing es otro servicio y tiene el suyo.
 */
export class SqsPoller {
  constructor(
    private readonly sqs: Pick<SQSClient, 'send'>,
    private readonly queueUrl: string,
    private readonly handler: (event: SQSEvent) => Promise<SQSBatchResponse>,
    private readonly logger: Logger,
    private readonly waitTimeSeconds = 20,
  ) {}

  async pollOnce(signal?: AbortSignal): Promise<{ received: number; failed: number }> {
    const { Messages = [] } = await this.sqs.send(
      new ReceiveMessageCommand({
        QueueUrl: this.queueUrl,
        MaxNumberOfMessages: 10,
        WaitTimeSeconds: this.waitTimeSeconds,
        MessageSystemAttributeNames: ['ApproximateReceiveCount'],
      }),
      { abortSignal: signal },
    );
    if (Messages.length === 0) return { received: 0, failed: 0 };

    const { batchItemFailures } = await this.handler({
      Records: Messages.map(toRecord(this.queueUrl)),
    });
    const failed = new Set(batchItemFailures.map((f) => f.itemIdentifier));
    const done = Messages.filter((m) => !failed.has(m.MessageId ?? ''));
    if (done.length > 0) {
      await this.sqs.send(
        new DeleteMessageBatchCommand({
          QueueUrl: this.queueUrl,
          Entries: done.map((m, i) => ({ Id: String(i), ReceiptHandle: m.ReceiptHandle })),
        }),
      );
    }
    return { received: Messages.length, failed: failed.size };
  }

  async run(signal: AbortSignal, retryDelayMs = 5000): Promise<void> {
    let failing = false;
    while (!signal.aborted) {
      try {
        await this.pollOnce(signal);
        if (failing) this.logger.info('La cola volvió a responder');
        failing = false;
      } catch (error) {
        if (signal.aborted) return;
        if (!failing)
          this.logger.error(
            `No se pudo leer la cola (se reintentará): ${(error as Error).message}`,
          );
        failing = true;
        await new Promise((resolve) => setTimeout(resolve, retryDelayMs));
      }
    }
  }
}

/** El mensaje de SQS con la forma que Lambda le da (SQSRecord). */
const toRecord =
  (queueUrl: string) =>
  (message: Message): SQSRecord => ({
    messageId: message.MessageId ?? '',
    receiptHandle: message.ReceiptHandle ?? '',
    body: message.Body ?? '',
    attributes: {
      ApproximateReceiveCount: message.Attributes?.ApproximateReceiveCount ?? '1',
      SentTimestamp: '',
      SenderId: '',
      ApproximateFirstReceiveTimestamp: '',
    },
    messageAttributes: {},
    md5OfBody: message.MD5OfBody ?? '',
    eventSource: 'aws:sqs',
    eventSourceARN: queueUrl,
    awsRegion: '',
  });

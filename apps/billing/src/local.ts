import { GetQueueUrlCommand, SQSClient } from '@aws-sdk/client-sqs';
import { buildBilling } from './infrastructure/container.js';
import { loadEnv } from './infrastructure/env.js';
import { createBillingSqsHandler } from './infrastructure/messaging/billing-sqs.handler.js';
import { SqsPoller, SqsVisibilityDelayer } from './infrastructure/messaging/sqs.js';

/**
 * Corredor LOCAL de billing: lee la cola charanatech-billing de LocalStack y
 * llama al mismo manejador que usaría una Lambda (src/lambda/handler.ts).
 * Antes: `pnpm infra:up` y el simulador de SUNAT encendido.
 */
const env = loadEnv(process.env);
if (!env.SQS_ENDPOINT) {
  throw new Error('Falta SQS_ENDPOINT en apps/billing/.env (copia .env.example)');
}
const sqs = new SQSClient({
  region: env.AWS_REGION,
  endpoint: env.SQS_ENDPOINT,
  credentials: { accessKeyId: 'test', secretAccessKey: 'test' },
});
const logger = {
  info: (m: string) => console.log(`[billing] ${m}`),
  error: (m: string) => console.error(`[billing] ${m}`),
};

const { QueueUrl } = await sqs.send(new GetQueueUrlCommand({ QueueName: env.BILLING_QUEUE }));
if (!QueueUrl) throw new Error(`No existe la cola ${env.BILLING_QUEUE} (¿reiniciaste LocalStack?)`);

const { bill, prisma } = buildBilling(env);
const handler = createBillingSqsHandler({
  bill,
  visibility: new SqsVisibilityDelayer(sqs, QueueUrl),
  logger,
});

const stop = new AbortController();
process.once('SIGINT', () => stop.abort());
process.once('SIGTERM', () => stop.abort());
logger.info(`Escuchando ${env.BILLING_QUEUE} · SUNAT en ${env.SUNAT_URL}`);
await new SqsPoller(sqs, QueueUrl, handler, logger).run(stop.signal);
await prisma.$disconnect();

import { SQSClient } from '@aws-sdk/client-sqs';
import type { SQSEvent } from 'aws-lambda';
import { buildBilling } from '../infrastructure/container.js';
import { loadEnv } from '../infrastructure/env.js';
import { createBillingSqsHandler } from '../infrastructure/messaging/billing-sqs.handler.js';
import { SqsVisibilityDelayer } from '../infrastructure/messaging/sqs.js';

/**
 * Cómo correría billing en AWS Lambda, conectada a la cola con un event source
 * mapping y ReportBatchItemFailures. NO se despliega (todo el trabajo de
 * facturación es solo local): existe para que se vea que el mismo manejador
 * sirve en los dos lados. BILLING_QUEUE_URL la daría Terraform.
 */
const env = loadEnv(process.env);
const queueUrl = process.env.BILLING_QUEUE_URL ?? '';
const { bill } = buildBilling(env);

export const handler = (event: SQSEvent) =>
  createBillingSqsHandler({
    bill,
    visibility: new SqsVisibilityDelayer(new SQSClient({ region: env.AWS_REGION }), queueUrl),
    logger: console,
  })(event);

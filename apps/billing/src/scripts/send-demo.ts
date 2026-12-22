import { IssueInvoiceUseCase } from '../application/issue-invoice.use-case.js';
import { SendInvoiceUseCase } from '../application/send-invoice.use-case.js';
import { loadEnv } from '../infrastructure/env.js';
import { createPrismaClient } from '../infrastructure/persistence/prisma.js';
import { PrismaInvoiceRepository } from '../infrastructure/persistence/prisma-invoice.repository.js';
import { SoapSunatGateway } from '../infrastructure/sunat/soap-sunat.gateway.js';
import { ublBoletaBuilder } from '../infrastructure/ubl/ubl-boleta.builder.js';

/**
 * Demostración del paso 46: emite la boleta de un pedido inventado y la envía al
 * simulador de SUNAT (que debe estar encendido).
 *
 *   pnpm --filter @charanatech/billing invoice:send [id-del-pedido]
 *
 * Con el mismo id, la segunda vez no reenvía: la boleta ya está resuelta.
 */
const env = loadEnv(process.env);
const prisma = createPrismaClient(env.DATABASE_URL);
const invoices = new PrismaInvoiceRepository(prisma);
const issue = new IssueInvoiceUseCase(invoices);
const send = new SendInvoiceUseCase(
  invoices,
  ublBoletaBuilder,
  new SoapSunatGateway({
    url: env.SUNAT_URL,
    username: `${env.SUNAT_RUC}${env.SUNAT_SOL_USER}`,
    password: env.SUNAT_SOL_PASSWORD,
    timeoutMs: env.SUNAT_TIMEOUT_MS,
  }),
  { ruc: env.SUNAT_RUC, name: env.ISSUER_NAME },
);

const orderId = process.argv[2] ?? `demo-${Date.now()}`;
try {
  const { invoice, created } = await issue.execute({
    orderId,
    currency: 'USD',
    lines: [
      { description: 'Audífonos inalámbricos Pulse', quantity: 1, unitPriceCents: 5999 },
      { description: 'Cable USB-C trenzado 2 m', quantity: 2, unitPriceCents: 1299 },
    ],
  });
  console.log(`${created ? 'Emitida' : 'Ya existía'} ${invoice.documentId} para ${orderId}`);
  const result = await send.execute(orderId);
  console.log(
    `SUNAT: ${result.status}${result.retry ? ' (se puede reintentar)' : ''} · ${result.detail}`,
  );
} finally {
  await prisma.$disconnect();
}

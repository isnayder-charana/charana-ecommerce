import { IssueInvoiceUseCase } from '../application/issue-invoice.use-case.js';
import { createPrismaClient } from '../infrastructure/persistence/prisma.js';
import { PrismaInvoiceRepository } from '../infrastructure/persistence/prisma-invoice.repository.js';

/**
 * Demostración del paso 45: emite la boleta de un pedido inventado DOS veces.
 *
 *   pnpm --filter @charanatech/billing invoice:demo [id-del-pedido]
 *
 * La segunda vez no crea otra: devuelve la misma (idempotencia).
 */
const databaseUrl = process.env.DATABASE_URL;
if (!databaseUrl) throw new Error('Falta DATABASE_URL en apps/billing/.env (copia .env.example)');

const prisma = createPrismaClient(databaseUrl);
const issue = new IssueInvoiceUseCase(new PrismaInvoiceRepository(prisma));
const order = {
  orderId: process.argv[2] ?? `demo-${Date.now()}`,
  currency: 'USD',
  lines: [
    { description: 'Audífonos inalámbricos Pulse', quantity: 1, unitPriceCents: 5999 },
    { description: 'Cable USB-C trenzado 2 m', quantity: 2, unitPriceCents: 1299 },
  ],
};

try {
  for (const attempt of [1, 2]) {
    const { invoice, created } = await issue.execute(order);
    const p = invoice.toPrimitives();
    const money = (cents: number) => (cents / 100).toFixed(2);
    console.log(
      `Intento ${attempt}: ${created ? 'CREADA' : 'ya existía'} ${invoice.documentId} ` +
        `para ${order.orderId} · venta ${money(p.lineExtensionCents)} + IGV ${money(p.taxCents)} = ${money(p.payableCents)} ${p.currency} · ${p.status}`,
    );
  }
} finally {
  await prisma.$disconnect();
}

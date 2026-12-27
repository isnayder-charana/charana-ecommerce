import { BillPaidOrderUseCase } from '../application/bill-paid-order.use-case.js';
import { GetInvoiceUseCase } from '../application/get-invoice.use-case.js';
import { IssueInvoiceUseCase } from '../application/issue-invoice.use-case.js';
import { SendInvoiceUseCase } from '../application/send-invoice.use-case.js';
import type { BillingEnv } from './env.js';
import { createPrismaClient } from './persistence/prisma.js';
import { PrismaInvoiceRepository } from './persistence/prisma-invoice.repository.js';
import { SoapSunatGateway } from './sunat/soap-sunat.gateway.js';
import { ublBoletaBuilder } from './ubl/ubl-boleta.builder.js';

/** Arma los casos de uso con sus adaptadores reales (lo usan el corredor local y la Lambda). */
export function buildBilling(env: BillingEnv) {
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
  return {
    prisma,
    invoices,
    issue,
    send,
    bill: new BillPaidOrderUseCase(issue, send),
    getInvoice: new GetInvoiceUseCase(invoices),
  };
}

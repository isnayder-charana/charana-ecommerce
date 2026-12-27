import { InMemoryInvoiceRepository } from '../infrastructure/persistence/in-memory-invoice.repository.js';
import { GetInvoiceUseCase } from './get-invoice.use-case.js';
import { IssueInvoiceUseCase } from './issue-invoice.use-case.js';

const issuedAt = new Date('2026-12-27T15:00:00.000Z');

async function setup() {
  const repo = new InMemoryInvoiceRepository();
  const { invoice } = await new IssueInvoiceUseCase(repo, () => issuedAt).execute({
    orderId: 'ord-1',
    currency: 'USD',
    lines: [{ description: 'Mouse', quantity: 2, unitPriceCents: 2500 }],
  });
  return { repo, invoice, get: new GetInvoiceUseCase(repo) };
}

describe('GetInvoiceUseCase', () => {
  it('null si el pedido todavía no tiene boleta', async () => {
    const { get } = await setup();
    expect(await get.byOrderId('otro')).toBeNull();
  });

  it('PENDING: sin respuesta de SUNAT y con el último error temporal', async () => {
    const { repo, invoice, get } = await setup();
    invoice.recordFailedAttempt('ECONNREFUSED');
    await repo.save(invoice);

    expect(await get.byOrderId('ord-1')).toEqual({
      documentId: 'B001-00000001',
      orderId: 'ord-1',
      status: 'PENDING',
      issuedAt: '2026-12-27T15:00:00.000Z',
      currency: 'USD',
      lines: [{ description: 'Mouse', quantity: 2, totalCents: 5000 }],
      totals: { lineExtensionCents: 4237, taxCents: 763, payableCents: 5000 },
      attempts: 1,
      sunat: null,
      lastError: 'ECONNREFUSED',
      xml: null,
      cdrXml: null,
    });
  });

  it('ACCEPTED: con el código de SUNAT, el XML y el CDR (y sin el error viejo)', async () => {
    const { repo, invoice, get } = await setup();
    invoice.recordFailedAttempt('timeout');
    invoice.accept({ code: '0', message: 'aceptada', xml: '<Invoice/>', cdrXml: '<CDR/>' });
    await repo.save(invoice);

    expect(await get.byOrderId('ord-1')).toMatchObject({
      status: 'ACCEPTED',
      sunat: { code: '0', message: 'aceptada' },
      lastError: null,
      xml: '<Invoice/>',
      cdrXml: '<CDR/>',
    });
  });

  it('REJECTED: con el motivo del rechazo', async () => {
    const { repo, invoice, get } = await setup();
    invoice.reject({ code: '2001', message: 'RUC no existe', xml: '<Invoice/>' });
    await repo.save(invoice);

    expect(await get.byOrderId('ord-1')).toMatchObject({
      status: 'REJECTED',
      sunat: { code: '2001', message: 'RUC no existe' },
      cdrXml: null,
    });
  });
});

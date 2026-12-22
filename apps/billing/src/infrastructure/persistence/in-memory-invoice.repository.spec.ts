import { InvoiceAlreadyExistsError, InvoiceConcurrencyError } from '../../domain/errors.js';
import { draftInvoice } from '../../domain/invoice.js';
import { InMemoryInvoiceRepository } from './in-memory-invoice.repository.js';

const draft = (orderId: string) =>
  draftInvoice({
    orderId,
    currency: 'USD',
    lines: [{ description: 'Mouse', quantity: 1, unitPriceCents: 2500 }],
    issuedAt: new Date(),
  });

describe('InMemoryInvoiceRepository', () => {
  it('no deja dos boletas para el mismo pedido', async () => {
    const repo = new InMemoryInvoiceRepository();
    await repo.createNumbered(draft('a'));
    await expect(repo.createNumbered(draft('a'))).rejects.toThrow(InvoiceAlreadyExistsError);
  });

  it('save sube la versión y rechaza una copia vieja', async () => {
    const repo = new InMemoryInvoiceRepository();
    const created = await repo.createNumbered(draft('a'));
    const copyA = (await repo.findByOrderId('a'))!;
    const copyB = (await repo.findByOrderId('a'))!;

    copyA.recordFailedAttempt('caído');
    await repo.save(copyA);
    copyB.recordFailedAttempt('otro');
    await expect(repo.save(copyB)).rejects.toThrow(InvoiceConcurrencyError);

    expect((await repo.findByOrderId('a'))?.toPrimitives()).toMatchObject({
      version: 2,
      lastError: 'caído',
    });
    expect(created.id).toBe(copyA.id);
    expect(await repo.findByOrderId('b')).toBeNull();
  });
});

import { InMemoryInvoiceRepository } from '../infrastructure/persistence/in-memory-invoice.repository.js';
import { BillPaidOrderUseCase } from './bill-paid-order.use-case.js';
import { IssueInvoiceUseCase } from './issue-invoice.use-case.js';
import { SendInvoiceUseCase } from './send-invoice.use-case.js';

describe('BillPaidOrderUseCase', () => {
  it('emite y envía; el mismo pedido otra vez no crea ni reenvía nada', async () => {
    const repo = new InMemoryInvoiceRepository();
    let sends = 0;
    const bill = new BillPaidOrderUseCase(
      new IssueInvoiceUseCase(repo),
      new SendInvoiceUseCase(
        repo,
        { build: () => '<Invoice/>' },
        {
          sendBill: async () => {
            sends++;
            return { outcome: 'accepted', code: '0', message: 'aceptada', cdrXml: '<CDR/>' };
          },
        },
        { ruc: '20000000001', name: 'X' },
      ),
    );
    const order = {
      orderId: 'o-1',
      currency: 'USD',
      lines: [{ description: 'Mouse', quantity: 1, unitPriceCents: 2500 }],
    };

    expect(await bill.execute(order)).toMatchObject({
      documentId: 'B001-00000001',
      status: 'ACCEPTED',
    });
    expect(await bill.execute(order)).toMatchObject({
      documentId: 'B001-00000001',
      detail: 'ya resuelta',
    });
    expect(repo.all()).toHaveLength(1);
    expect(sends).toBe(1);
  });
});

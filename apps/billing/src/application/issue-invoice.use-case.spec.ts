import { InvoiceAlreadyExistsError } from '../domain/errors.js';
import type { Invoice, InvoiceDraft } from '../domain/invoice.js';
import { InMemoryInvoiceRepository } from '../infrastructure/persistence/in-memory-invoice.repository.js';
import { IssueInvoiceUseCase } from './issue-invoice.use-case.js';

const order = (orderId: string) => ({
  orderId,
  currency: 'USD',
  lines: [{ description: 'Mouse', quantity: 1, unitPriceCents: 2500 }],
});

describe('IssueInvoiceUseCase', () => {
  it('numera las boletas en orden, una por pedido', async () => {
    const repo = new InMemoryInvoiceRepository();
    const issue = new IssueInvoiceUseCase(repo, () => new Date('2026-12-22T00:00:00Z'));

    const a = await issue.execute(order('a'));
    const b = await issue.execute(order('b'));

    expect([a.created, b.created]).toEqual([true, true]);
    expect([a.invoice.documentId, b.invoice.documentId]).toEqual([
      'B001-00000001',
      'B001-00000002',
    ]);
    expect(a.invoice.toPrimitives().issuedAt).toEqual(new Date('2026-12-22T00:00:00Z'));
  });

  it('es idempotente: el mismo pedido dos veces es la misma boleta', async () => {
    const repo = new InMemoryInvoiceRepository();
    const issue = new IssueInvoiceUseCase(repo);

    const first = await issue.execute(order('a'));
    const again = await issue.execute(order('a'));

    expect(again).toMatchObject({ created: false });
    expect(again.invoice.id).toBe(first.invoice.id);
    expect(repo.all()).toHaveLength(1);
  });

  it('si pierde la carrera contra otro proceso, devuelve la boleta ganadora', async () => {
    const repo = new InMemoryInvoiceRepository();
    const winner = await new IssueInvoiceUseCase(repo).execute(order('a'));
    // Simula que findByOrderId llegó tarde: no vio la boleta, pero el INSERT choca.
    let calls = 0;
    const racing = {
      findByOrderId: async (id: string) => (calls++ === 0 ? null : repo.findByOrderId(id)),
      createNumbered: (draft: InvoiceDraft) => repo.createNumbered(draft),
      save: (invoice: Invoice) => repo.save(invoice),
    };

    const result = await new IssueInvoiceUseCase(racing).execute(order('a'));
    expect(result.created).toBe(false);
    expect(result.invoice.id).toBe(winner.invoice.id);
  });

  it('propaga el error si la ganadora no aparece', async () => {
    const failing = {
      findByOrderId: async () => null,
      createNumbered: async () => {
        throw new InvoiceAlreadyExistsError('a');
      },
      save: async () => {},
    };
    await expect(new IssueInvoiceUseCase(failing).execute(order('a'))).rejects.toThrow(
      InvoiceAlreadyExistsError,
    );
  });

  it('propaga cualquier otro error del repositorio', async () => {
    const broken = {
      findByOrderId: async () => null,
      createNumbered: async () => {
        throw new Error('sin conexión');
      },
      save: async () => {},
    };
    await expect(new IssueInvoiceUseCase(broken).execute(order('a'))).rejects.toThrow(
      'sin conexión',
    );
  });
});

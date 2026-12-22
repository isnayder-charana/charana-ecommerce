import { InvoiceConcurrencyError } from '../domain/errors.js';
import { InMemoryInvoiceRepository } from '../infrastructure/persistence/in-memory-invoice.repository.js';
import { IssueInvoiceUseCase } from './issue-invoice.use-case.js';
import type { SunatGateway, SunatResult } from './ports.js';
import { InvoiceNotFoundError, SendInvoiceUseCase } from './send-invoice.use-case.js';

const issuer = { ruc: '20000000001', name: 'CHARANATECH' };
const xml = { build: () => '<Invoice/>' };

async function setup(...results: SunatResult[]) {
  const repo = new InMemoryInvoiceRepository();
  await new IssueInvoiceUseCase(repo).execute({
    orderId: 'ord-1',
    currency: 'USD',
    lines: [{ description: 'Mouse', quantity: 1, unitPriceCents: 2500 }],
  });
  const sent: string[] = [];
  const sunat: SunatGateway = {
    sendBill: async (baseName) => {
      sent.push(baseName);
      const next = results.shift();
      if (!next) throw new Error('no se esperaba otro envío');
      return next;
    },
  };
  return { repo, sent, send: new SendInvoiceUseCase(repo, xml, sunat, issuer) };
}

const stored = async (repo: InMemoryInvoiceRepository) =>
  (await repo.findByOrderId('ord-1'))?.toPrimitives();

describe('SendInvoiceUseCase', () => {
  it('aceptada: guarda el XML enviado y el CDR', async () => {
    const { repo, send, sent } = await setup({
      outcome: 'accepted',
      code: '0',
      message: 'aceptada',
      cdrXml: '<CDR/>',
    });

    expect(await send.execute('ord-1')).toEqual({
      documentId: 'B001-00000001',
      status: 'ACCEPTED',
      retry: false,
      detail: '0 aceptada',
    });
    expect(sent).toEqual(['20000000001-03-B001-00000001']);
    expect(await stored(repo)).toMatchObject({
      status: 'ACCEPTED',
      xml: '<Invoice/>',
      cdrXml: '<CDR/>',
      version: 2,
    });
  });

  it('rechazada: no se reintenta', async () => {
    const { repo, send } = await setup({ outcome: 'rejected', code: '2005', message: 'no cuadra' });
    expect(await send.execute('ord-1')).toMatchObject({
      status: 'REJECTED',
      retry: false,
      detail: '2005 no cuadra',
    });
    expect(await stored(repo)).toMatchObject({ sunatCode: '2005' });
  });

  it('fallo temporal: sigue PENDING, cuenta el intento y pide reintentar', async () => {
    const { repo, send } = await setup(
      { outcome: 'retry', reason: '0109 no disponible' },
      { outcome: 'accepted', code: '0', message: 'aceptada', cdrXml: '<CDR/>' },
    );
    expect(await send.execute('ord-1')).toMatchObject({
      status: 'PENDING',
      retry: true,
      detail: '0109 no disponible',
    });
    expect(await stored(repo)).toMatchObject({ attempts: 1, lastError: '0109 no disponible' });

    expect(await send.execute('ord-1')).toMatchObject({ status: 'ACCEPTED', retry: false });
  });

  it('una boleta ya resuelta no se vuelve a enviar', async () => {
    const { send, sent } = await setup({
      outcome: 'accepted',
      code: '0',
      message: 'ok',
      cdrXml: null,
    });
    await send.execute('ord-1');
    expect(await send.execute('ord-1')).toMatchObject({
      status: 'ACCEPTED',
      retry: false,
      detail: 'ya resuelta',
    });
    expect(sent).toHaveLength(1);
  });

  it('falla si el pedido no tiene boleta', async () => {
    const { send } = await setup();
    await expect(send.execute('otro')).rejects.toThrow(InvoiceNotFoundError);
  });

  it('si otro proceso la cambió mientras tanto, save avisa', async () => {
    const { repo, send } = await setup({
      outcome: 'accepted',
      code: '0',
      message: 'ok',
      cdrXml: null,
    });
    const original = repo.save.bind(repo);
    repo.save = async (invoice) => {
      const other = (await repo.findByOrderId('ord-1'))!;
      other.recordFailedAttempt('otro proceso');
      await original(other);
      return original(invoice);
    };
    await expect(send.execute('ord-1')).rejects.toThrow(InvoiceConcurrencyError);
  });
});

import { IssueInvoiceUseCase } from '../../src/application/issue-invoice.use-case.js';
import { InvoiceAlreadyExistsError, InvoiceConcurrencyError } from '../../src/domain/errors.js';
import { draftInvoice } from '../../src/domain/invoice.js';
import {
  createPrismaClient,
  type PrismaClient,
} from '../../src/infrastructure/persistence/prisma.js';
import { PrismaInvoiceRepository } from '../../src/infrastructure/persistence/prisma-invoice.repository.js';

/** Contra el PostgreSQL de verdad (base charanatech_billing_test): lo que un Map no puede probar. */
const order = (orderId: string) => ({
  orderId,
  currency: 'USD',
  lines: [
    { description: 'Audífonos', quantity: 1, unitPriceCents: 5999 },
    { description: 'Cable', quantity: 3, unitPriceCents: 1299 },
  ],
});

describe('PrismaInvoiceRepository (PostgreSQL)', () => {
  let prisma: PrismaClient;
  let repo: PrismaInvoiceRepository;

  beforeAll(() => {
    prisma = createPrismaClient(process.env.TEST_DATABASE_URL ?? '');
    repo = new PrismaInvoiceRepository(prisma);
  });
  beforeEach(async () => {
    await prisma.$executeRaw`TRUNCATE invoices, invoice_series`;
  });
  afterAll(() => prisma.$disconnect());

  const numbers = async () =>
    (await prisma.invoice.findMany({ orderBy: { number: 'asc' } })).map((i) => i.number);

  it('guarda y lee la boleta completa, con sus líneas', async () => {
    const created = await repo.createNumbered(
      draftInvoice({ ...order('a'), issuedAt: new Date() }),
    );
    const read = await repo.findByOrderId('a');
    expect(read?.toPrimitives()).toEqual(created.toPrimitives());
    expect(read?.documentId).toBe('B001-00000001');
  });

  it('con 20 pedidos a la vez, los números son 1..20: sin repetidos ni huecos', async () => {
    const issue = new IssueInvoiceUseCase(repo);
    await Promise.all(Array.from({ length: 20 }, (_, i) => issue.execute(order(`o-${i}`))));
    expect(await numbers()).toEqual(Array.from({ length: 20 }, (_, i) => i + 1));
  });

  it('el mismo pedido 5 veces a la vez: una sola boleta, y el número perdido se recupera', async () => {
    const issue = new IssueInvoiceUseCase(repo);
    const results = await Promise.all(Array.from({ length: 5 }, () => issue.execute(order('dup'))));

    expect(results.filter((r) => r.created)).toHaveLength(1);
    expect(new Set(results.map((r) => r.invoice.id)).size).toBe(1);
    // Las 4 transacciones que chocaron con UNIQUE(order_id) deshicieron su +1:
    // la siguiente boleta es la 2, no la 6.
    await issue.execute(order('next'));
    expect(await numbers()).toEqual([1, 2]);
  });

  it('createNumbered avisa si el pedido ya tiene boleta', async () => {
    await repo.createNumbered(draftInvoice({ ...order('a'), issuedAt: new Date() }));
    await expect(
      repo.createNumbered(draftInvoice({ ...order('a'), issuedAt: new Date() })),
    ).rejects.toThrow(InvoiceAlreadyExistsError);
  });

  it('save aplica el bloqueo optimista', async () => {
    await repo.createNumbered(draftInvoice({ ...order('a'), issuedAt: new Date() }));
    const first = await repo.findByOrderId('a');
    const second = await repo.findByOrderId('a');
    if (!first || !second) throw new Error('falta la boleta');

    first.accept({ code: '0', message: 'aceptada', xml: '<Invoice/>', cdrXml: '<CDR/>' });
    await repo.save(first);
    second.recordFailedAttempt('llegué tarde');
    await expect(repo.save(second)).rejects.toThrow(InvoiceConcurrencyError);

    expect((await repo.findByOrderId('a'))?.toPrimitives()).toMatchObject({
      status: 'ACCEPTED',
      cdrXml: '<CDR/>',
      version: 2,
    });
  });

  it('PostgreSQL rechaza montos que no cuadran aunque el código fallara', async () => {
    await expect(
      prisma.$executeRaw`INSERT INTO invoices (id, order_id, series, number, currency, lines,
        line_extension_cents, tax_cents, payable_cents, status, issued_at, updated_at)
        VALUES (gen_random_uuid(), 'x', 'B001', 99, 'USD', '[]', 100, 18, 200, 'PENDING', now(), now())`,
    ).rejects.toThrow(/invoices_amounts_check/);
  });
});

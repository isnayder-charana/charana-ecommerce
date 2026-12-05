import {
  InsufficientStockError,
  Product,
  SkuAlreadyExistsError,
} from '../../src/modules/catalog/domain/index.js';
import { PrismaProductRepository } from '../../src/modules/catalog/infrastructure/persistence/prisma-product.repository.js';
import { PRODUCT_SEED } from '../../src/modules/catalog/infrastructure/persistence/product.seed.js';
import { CatalogStockGateway } from '../../src/modules/orders/infrastructure/catalog/catalog-stock.gateway.js';
import { ConcurrencyError } from '../../src/shared/domain/index.js';
import {
  createPrismaClient,
  type PrismaClient,
} from '../../src/shared/infrastructure/database/prisma.js';

/**
 * Prueba el adaptador contra un PostgreSQL de verdad. Aquí se comprueba lo que un
 * repositorio en memoria no puede demostrar: índices, búsqueda, transacciones
 * y bloqueo optimista bajo concurrencia real.
 */
describe('PrismaProductRepository (PostgreSQL)', () => {
  let prisma: PrismaClient;
  let repo: PrismaProductRepository;
  const audifonos = PRODUCT_SEED[0]!;
  const cargador = PRODUCT_SEED[1]!;

  beforeAll(() => {
    prisma = createPrismaClient(process.env.TEST_DATABASE_URL!);
    repo = new PrismaProductRepository(prisma);
  });

  beforeEach(async () => {
    await prisma.product.deleteMany();
    await prisma.product.createMany({ data: PRODUCT_SEED });
  });

  afterAll(async () => {
    await prisma.$disconnect();
  });

  it('lee por id y por SKU', async () => {
    expect((await repo.findById(audifonos.id))?.sku.value).toBe('CT-AUD-001');
    expect((await repo.findBySku('CT-CHG-001'))?.id).toBe(cargador.id);
    expect(await repo.findById('00000000-0000-4000-8000-000000000000')).toBeNull();
  });

  it('inserta un producto nuevo con versión 1', async () => {
    const product = Product.create({
      id: '11111111-1111-4111-8111-111111111111',
      sku: 'CT-FUN-001',
      name: 'Funda MagSafe',
      description: 'Silicona',
      category: 'fundas',
      priceCents: 1999,
      currency: 'USD',
      stock: 5,
    });
    await repo.save(product);
    expect((await repo.findById(product.id))?.toPrimitives()).toMatchObject({
      sku: 'CT-FUN-001',
      version: 1,
    });
  });

  it('traduce un SKU duplicado (índice único) a SkuAlreadyExistsError', async () => {
    const duplicate = Product.create({
      id: '22222222-2222-4222-8222-222222222222',
      sku: 'CT-AUD-001',
      name: 'Copia',
      description: '',
      category: 'audio',
      priceCents: 100,
      currency: 'USD',
      stock: 1,
    });
    await expect(repo.save(duplicate)).rejects.toThrow(SkuAlreadyExistsError);
  });

  it('la base rechaza stock negativo aunque alguien salte el dominio (CHECK)', async () => {
    await expect(
      prisma.product.update({ where: { id: audifonos.id }, data: { stock: -1 } }),
    ).rejects.toThrow(/products_stock_check/);
  });

  describe('búsqueda', () => {
    it('usa la búsqueda de texto completo y exige todas las palabras', async () => {
      const usbc = await repo.search({ query: 'usb-c', page: 1, pageSize: 10 });
      expect(usbc.items.map((p) => p.sku.value).sort()).toEqual([
        'CT-CAB-001',
        'CT-CHG-001',
        'CT-STO-001',
      ]);

      const cableUsb = await repo.search({ query: 'cable usb', page: 1, pageSize: 10 });
      expect(cableUsb.items.map((p) => p.sku.value)).toEqual(['CT-CAB-001']);
    });

    it('busca por prefijo ("teclad" encuentra "Teclado")', async () => {
      const result = await repo.search({ query: 'teclad', page: 1, pageSize: 10 });
      expect(result.items.map((p) => p.sku.value)).toEqual(['CT-PER-001']);
    });

    it('filtra por categoría, ordena por nombre y pagina', async () => {
      const page2 = await repo.search({ category: 'perifericos', page: 2, pageSize: 1 });
      expect(page2.total).toBe(2);
      expect(page2.items.map((p) => p.name)).toEqual(['Teclado mecánico compacto']);
    });

    it('ignora símbolos que cambiarían la búsqueda (%, _, *, -)', async () => {
      const result = await repo.search({ query: '-* "+ % _', page: 1, pageSize: 10 });
      expect(result.total).toBe(6);
    });

    it('no distingue mayúsculas ni tildes ("AUDIFONOS" encuentra "Audífonos")', async () => {
      const result = await repo.search({ query: 'AUDIFONOS', page: 1, pageSize: 10 });
      expect(result.items.map((p) => p.sku.value)).toEqual(['CT-AUD-001']);

      const bateria = await repo.search({ query: 'bateria', page: 1, pageSize: 10 });
      expect(bateria.items.map((p) => p.sku.value)).toEqual(['CT-AUD-001']); // "batería"
    });

    it('combina texto y categoría, y pagina sobre los resultados', async () => {
      const usbc = await repo.search({ query: 'usb', category: 'cables', page: 1, pageSize: 10 });
      expect(usbc.items.map((p) => p.sku.value)).toEqual(['CT-CAB-001']);

      const page2 = await repo.search({ query: 'usb', page: 2, pageSize: 2 });
      expect(page2.total).toBe(3);
      expect(page2.items).toHaveLength(1);
    });

    it('sin coincidencias devuelve una página vacía', async () => {
      const result = await repo.search({ query: 'impresora', page: 1, pageSize: 10 });
      expect(result).toEqual({ items: [], total: 0 });
    });

    it('PostgreSQL puede usar el índice GIN para buscar', async () => {
      // Con 6 filas PostgreSQL prefiere leer la tabla entera (es más rápido);
      // desactivamos esa opción solo en esta transacción para ver si el índice sirve.
      const plan = await prisma.$transaction(async (tx) => {
        await tx.$executeRaw`SET LOCAL enable_seqscan = off`;
        return tx.$queryRaw<{ 'QUERY PLAN': string }[]>`
          EXPLAIN SELECT id FROM products
          WHERE products_search_document(name, description) @@ to_tsquery('simple', 'cable:*')`;
      });
      expect(plan.map((row) => row['QUERY PLAN']).join('\n')).toContain('products_search_idx');
    });
  });

  describe('bloqueo optimista', () => {
    it('rechaza guardar una copia vieja del producto', async () => {
      const first = (await repo.findById(audifonos.id))!;
      const second = (await repo.findById(audifonos.id))!;

      first.reserveStock(1);
      await repo.save(first); // versión 1 → 2

      second.reserveStock(1); // todavía cree que es la versión 1
      await expect(repo.save(second)).rejects.toThrow(ConcurrencyError);
      expect((await repo.findById(audifonos.id))?.stock).toBe(audifonos.stock - 1);
    });

    it('saveAll es todo o nada: si uno falla, PostgreSQL deshace los demás', async () => {
      const a = (await repo.findById(audifonos.id))!;
      const stale = (await repo.findById(cargador.id))!;
      const fresh = (await repo.findById(cargador.id))!;
      fresh.reserveStock(1);
      await repo.save(fresh);

      a.reserveStock(5);
      stale.reserveStock(5);
      await expect(repo.saveAll([a, stale])).rejects.toThrow(ConcurrencyError);
      expect((await repo.findById(audifonos.id))?.stock).toBe(audifonos.stock); // sin cambios
    });

    it('con 10 compras simultáneas nunca vende más stock del que hay', async () => {
      const gateway = new CatalogStockGateway(repo);
      // Stock 25, cada compra pide 3 → solo 8 pueden completarse.
      const results = await Promise.allSettled(
        Array.from({ length: 10 }, () =>
          gateway.reserve([{ productId: audifonos.id, quantity: 3 }]),
        ),
      );

      const ok = results.filter((r) => r.status === 'fulfilled').length;
      const sinStock = results.filter(
        (r) => r.status === 'rejected' && r.reason instanceof InsufficientStockError,
      ).length;
      const stock = (await repo.findById(audifonos.id))!.stock;

      expect(stock).toBe(audifonos.stock - ok * 3);
      expect(stock).toBeGreaterThanOrEqual(0);
      expect(ok + sinStock).toBe(10); // ninguna terminó en un error de concurrencia
    });
  });
});

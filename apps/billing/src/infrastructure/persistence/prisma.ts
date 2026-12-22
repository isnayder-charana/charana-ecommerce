import { PrismaPg } from '@prisma/adapter-pg';
import { PrismaClient } from '../../generated/prisma/client.js';

/**
 * Cliente de Prisma para la base de facturación, con el mismo "driver adapter"
 * (`pg`) que usa la API para el catálogo.
 */
export function createPrismaClient(databaseUrl: string): PrismaClient {
  return new PrismaClient({
    adapter: new PrismaPg({ connectionString: databaseUrl, connectionTimeoutMillis: 10_000 }),
  });
}

export type { PrismaClient };

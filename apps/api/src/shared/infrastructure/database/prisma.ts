import { PrismaPg } from '@prisma/adapter-pg';
import type { PoolConfig } from 'pg';
import { PrismaClient } from '../../../generated/prisma/client.js';

/**
 * Cuánto esperamos a que PostgreSQL acepte la conexión. En Neon (paso 41) la
 * base se "duerme" tras 5 minutos sin uso y la primera conexión la despierta,
 * así que damos margen: la Lambda de la API tiene 29 s en total.
 */
export const CONNECTION_TIMEOUT_MS = 10_000;

/**
 * Traduce DATABASE_URL a la configuración del pool de `pg` (node-postgres).
 *
 * A diferencia del conector de MySQL (pasos 7 y 30), `pg` entiende la URL
 * completa, TLS incluido: `?sslmode=verify-full` exige TLS y comprueba que el
 * certificado sea del host. Ya no hace falta traducir parámetros a mano.
 * (Neon usa certificados de una autoridad pública, que Node ya trae).
 */
export function pgConfigFromUrl(databaseUrl: string, poolMax?: number): PoolConfig {
  return {
    connectionString: databaseUrl,
    connectionTimeoutMillis: CONNECTION_TIMEOUT_MS,
    // Cuántas conexiones puede abrir el pool a la vez (pg usa 10 si no se indica).
    ...(poolMax && { max: poolMax }),
  };
}

/**
 * Crea el cliente de Prisma para PostgreSQL. Prisma 7 no trae un motor en
 * Rust: habla con la base a través de un "driver adapter" (aquí, `pg`).
 */
export function createPrismaClient(databaseUrl: string, poolMax?: number): PrismaClient {
  return new PrismaClient({ adapter: new PrismaPg(pgConfigFromUrl(databaseUrl, poolMax)) });
}

export type { PrismaClient };
export const PRISMA_CLIENT = Symbol('PrismaClient');

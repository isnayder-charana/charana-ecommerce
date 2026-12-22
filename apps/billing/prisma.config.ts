import { defineConfig } from 'prisma/config';

// El CLI de Prisma no lee .env por sí solo: lo cargamos si existe.
try {
  process.loadEnvFile('.env');
} catch {
  // Sin .env usamos el valor por defecto de compose.yaml.
}

/** Configuración del CLI de Prisma para la base de FACTURACIÓN (no la del catálogo). */
export default defineConfig({
  schema: 'prisma/schema.prisma',
  migrations: { path: 'prisma/migrations' },
  datasource: {
    url:
      process.env.DATABASE_URL ??
      'postgresql://charanatech:charanatech@localhost:5432/charanatech_billing',
  },
});

import { z } from 'zod';

/**
 * Configuración de billing. Los valores por defecto apuntan al simulador
 * (paso 44) con la empresa de PRUEBA de SUNAT: no son secretos.
 */
const envSchema = z.object({
  DATABASE_URL: z
    .string()
    .startsWith('postgresql://', 'DATABASE_URL debe ser una URL de PostgreSQL'),
  SUNAT_URL: z.url().default('http://localhost:8085/billService'),
  SUNAT_RUC: z
    .string()
    .regex(/^\d{11}$/, 'SUNAT_RUC debe tener 11 dígitos')
    .default('20000000001'),
  SUNAT_SOL_USER: z.string().min(1).default('MODDATOS'),
  SUNAT_SOL_PASSWORD: z.string().min(1).default('moddatos'),
  SUNAT_TIMEOUT_MS: z.coerce.number().int().positive().default(10_000),
  ISSUER_NAME: z.string().min(1).default('CHARANATECH S.A.C. (DEMO)'),
  // Cola de pedidos pagados (paso 47). En tu PC, la de LocalStack.
  AWS_REGION: z.string().min(1).default('us-east-2'),
  SQS_ENDPOINT: z.url().optional(),
  BILLING_QUEUE: z.string().min(1).default('charanatech-billing'),
  // Ruta GET /invoices/{orderId} (paso 48), con la forma de API Gateway.
  BILLING_HTTP_PORT: z.coerce.number().int().min(1).max(65_535).default(8086),
});
export type BillingEnv = z.infer<typeof envSchema>;

export function loadEnv(source: Record<string, string | undefined>): BillingEnv {
  const result = envSchema.safeParse(source);
  if (!result.success) {
    const problems = result.error.issues.map((i) => `${i.path.join('.')}: ${i.message}`).join('; ');
    throw new Error(`Configuración inválida de billing: ${problems}`);
  }
  return result.data;
}

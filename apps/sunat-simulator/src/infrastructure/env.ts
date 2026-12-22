import { z } from 'zod';

/**
 * Configuración del simulador. Los valores por defecto son los de la empresa de
 * PRUEBA que SUNAT publica para su servicio beta (RUC 20000000001, usuario
 * MODDATOS): no son secretos.
 */
const envSchema = z.object({
  PORT: z.coerce.number().int().min(0).default(8085),
  SIM_RUC: z
    .string()
    .regex(/^\d{11}$/, 'SIM_RUC debe tener 11 dígitos')
    .default('20000000001'),
  SIM_SOL_USER: z.string().min(1).default('MODDATOS'),
  SIM_SOL_PASSWORD: z.string().min(1).default('moddatos'),
  SIM_FAILURE_RATE: z.coerce.number().min(0).max(1).default(0),
  SIM_LATENCY_MS: z.coerce.number().int().min(0).default(0),
  SIM_LOG_XML: z
    .enum(['true', 'false'])
    .default('false')
    .transform((value) => value === 'true'),
});
export type SimulatorEnv = z.infer<typeof envSchema>;

export function loadEnv(source: Record<string, string | undefined>): SimulatorEnv {
  const result = envSchema.safeParse(source);
  if (!result.success) {
    const problems = result.error.issues.map((i) => `${i.path.join('.')}: ${i.message}`).join('; ');
    throw new Error(`Configuración inválida del simulador: ${problems}`);
  }
  return result.data;
}

import { loadEnv } from './env.js';

const DATABASE_URL = 'postgresql://u:p@localhost:5432/charanatech_billing';

describe('loadEnv', () => {
  it('apunta al simulador con la empresa de prueba por defecto', () => {
    expect(loadEnv({ DATABASE_URL })).toEqual({
      DATABASE_URL,
      SUNAT_URL: 'http://localhost:8085/billService',
      SUNAT_RUC: '20000000001',
      SUNAT_SOL_USER: 'MODDATOS',
      SUNAT_SOL_PASSWORD: 'moddatos',
      SUNAT_TIMEOUT_MS: 10_000,
      ISSUER_NAME: 'CHARANATECH S.A.C. (DEMO)',
      AWS_REGION: 'us-east-2',
      BILLING_QUEUE: 'charanatech-billing',
      BILLING_HTTP_PORT: 8086,
    });
  });

  it('explica qué variable está mal', () => {
    expect(() => loadEnv({ DATABASE_URL: 'mysql://x', SUNAT_RUC: '1' })).toThrow(
      /DATABASE_URL: .*PostgreSQL; SUNAT_RUC: SUNAT_RUC debe tener 11 dígitos/,
    );
  });
});

import { CONNECTION_TIMEOUT_MS, pgConfigFromUrl } from './prisma.js';

describe('pgConfigFromUrl', () => {
  it('pasa la URL tal cual a pg, con margen para despertar la base', () => {
    const url = 'postgresql://u:p@localhost:5432/charanatech';
    expect(pgConfigFromUrl(url)).toEqual({
      connectionString: url,
      connectionTimeoutMillis: CONNECTION_TIMEOUT_MS,
    });
  });

  it('respeta los parámetros de TLS de la URL (pg los interpreta)', () => {
    const url = 'postgresql://u:p@ep-x-pooler.us-east-2.aws.neon.tech/db?sslmode=verify-full';
    expect(pgConfigFromUrl(url).connectionString).toBe(url);
  });

  it('espera como máximo 10 s a que la base acepte la conexión', () => {
    expect(CONNECTION_TIMEOUT_MS).toBe(10_000);
  });
});

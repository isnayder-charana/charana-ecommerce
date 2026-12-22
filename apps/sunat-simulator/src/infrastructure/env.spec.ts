import { loadEnv } from './env.js';

describe('loadEnv', () => {
  it('usa la empresa de prueba de SUNAT por defecto', () => {
    expect(loadEnv({})).toEqual({
      PORT: 8085,
      SIM_RUC: '20000000001',
      SIM_SOL_USER: 'MODDATOS',
      SIM_SOL_PASSWORD: 'moddatos',
      SIM_FAILURE_RATE: 0,
      SIM_LATENCY_MS: 0,
      SIM_LOG_XML: false,
    });
  });

  it('convierte los textos del .env', () => {
    const env = loadEnv({ PORT: '9000', SIM_FAILURE_RATE: '0.3', SIM_LOG_XML: 'true' });
    expect(env).toMatchObject({ PORT: 9000, SIM_FAILURE_RATE: 0.3, SIM_LOG_XML: true });
  });

  it('explica qué variable está mal', () => {
    expect(() => loadEnv({ SIM_RUC: '123', SIM_FAILURE_RATE: '2' })).toThrow(
      /SIM_RUC: SIM_RUC debe tener 11 dígitos; SIM_FAILURE_RATE/,
    );
  });
});

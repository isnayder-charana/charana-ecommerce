import base from './jest.config.js';

/**
 * Tests de integración: usan la base charanatech_billing_test del PostgreSQL de
 * compose.yaml. Antes de correrlos: `pnpm infra:up` en la raíz del repo.
 */
export default {
  ...base,
  roots: ['<rootDir>/test/integration'],
  testRegex: '.*\\.integration-spec\\.ts$',
  globalSetup: '<rootDir>/test/integration/global-setup.js',
  collectCoverageFrom: undefined,
  coverageThreshold: undefined,
  testTimeout: 30_000,
};

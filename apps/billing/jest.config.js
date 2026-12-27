/** @type {import('jest').Config} */
export default {
  testEnvironment: 'node',
  roots: ['<rootDir>/src'],
  testRegex: '.*\\.spec\\.ts$',
  // El código es ESM: Jest debe tratar los .ts como módulos ES (igual que en apps/workers).
  extensionsToTreatAsEsm: ['.ts'],
  transform: {
    '^.+\\.ts$': [
      '@swc/jest',
      { module: { type: 'es6' }, jsc: { target: 'es2024', parser: { syntax: 'typescript' } } },
    ],
  },
  moduleNameMapper: { '^(\\.{1,2}/.*)\\.js$': '$1' },
  moduleFileExtensions: ['ts', 'js', 'json'],
  collectCoverageFrom: [
    'src/**/*.ts',
    '!src/generated/**', // código generado por Prisma
    '!src/scripts/**',
    // Puntos de entrada: solo conectan piezas (se prueban a mano con LocalStack).
    '!src/local.ts',
    '!src/lambda/**',
    '!src/infrastructure/container.ts',
    '!src/testing/**',
    // Hablan con PostgreSQL: los cubre `pnpm test:integration` (necesita Docker).
    '!src/**/prisma*.ts',
  ],
  coverageDirectory: 'coverage',
  coverageThreshold: {
    global: { branches: 80, functions: 80, lines: 80, statements: 80 },
  },
};

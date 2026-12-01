import { defineConfig } from 'vitest/config';
import path from 'path';

export default defineConfig({
  resolve: {
    alias: { '@': path.resolve(import.meta.dirname, 'src') },
  },
  test: {
    environment: 'node',
    include: ['tests/**/*.test.ts'],
    // Unit tests never touch the real database or network: Prisma and fetch are mocked per test
    env: {
      AUTH_SECRET: 'test-secret-for-unit-tests-only-0123456789',
      DATABASE_URL: 'postgresql://user:pass@localhost:5432/test',
    },
  },
});

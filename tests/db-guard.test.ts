import { afterEach, describe, expect, it } from 'vitest';
import { assertSafeDatabase, isProductionDatabase } from '@/lib/dbGuard';

const PROD = 'postgresql://u:p@ep-prod-123456-pooler.c-4.ap-southeast-1.aws.neon.tech/neondb?sslmode=require';
const PROD_DIRECT = 'postgresql://u:p@ep-prod-123456.c-4.ap-southeast-1.aws.neon.tech/neondb';
const DEV = 'postgresql://u:p@ep-dev-654321-pooler.c-4.ap-southeast-1.aws.neon.tech/neondb?sslmode=require';

describe('production database guard', () => {
  const saved = { ...process.env };
  afterEach(() => {
    process.env = { ...saved };
  });

  it('recognises the production endpoint, pooled or direct', () => {
    expect(isProductionDatabase(PROD, ['ep-prod-123456'])).toBe(true);
    expect(isProductionDatabase(PROD_DIRECT, ['ep-prod-123456'])).toBe(true);
    expect(isProductionDatabase(DEV, ['ep-prod-123456'])).toBe(false);
  });

  it('does not match look-alike endpoints', () => {
    expect(isProductionDatabase('postgresql://u:p@ep-prod-1234567.c-4.aws.neon.tech/db', ['ep-prod-123456'])).toBe(false);
  });

  it('refuses production outside the production deployment', () => {
    process.env.PRODUCTION_DB_HOSTS = 'ep-prod-123456';
    delete process.env.VERCEL_ENV;
    expect(() => assertSafeDatabase(PROD)).toThrow(/PRODUCTION/);
    process.env.VERCEL_ENV = 'preview';
    expect(() => assertSafeDatabase(PROD)).toThrow(/PRODUCTION/);
  });

  it('allows production only on the live deployment, and development anywhere', () => {
    process.env.PRODUCTION_DB_HOSTS = 'ep-prod-123456';
    process.env.VERCEL_ENV = 'production';
    expect(() => assertSafeDatabase(PROD)).not.toThrow();
    delete process.env.VERCEL_ENV;
    expect(() => assertSafeDatabase(DEV)).not.toThrow();
  });
});

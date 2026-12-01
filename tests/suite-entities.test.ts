import { describe, expect, it } from 'vitest';
import { ENTITIES, getEntity } from '@/lib/suite/entities';

describe('record type lookup', () => {
  it('only returns real record types (no inherited object properties)', () => {
    expect(getEntity('deals')).toBeDefined();
    for (const name of ['toString', 'constructor', '__proto__', 'hasOwnProperty', 'valueOf']) {
      expect(getEntity(name)).toBeUndefined();
    }
  });

  it('pull requests are read-only', () => {
    expect(getEntity('code')?.readOnly).toBe(true);
  });
});

describe('input validation', () => {
  const components = ENTITIES.components.create;

  it('accepts owner/repo and rejects path tricks', () => {
    expect(components.partial().safeParse({ repoFullName: 'acme/web-app' }).success).toBe(true);
    expect(components.partial().safeParse({ repoFullName: '' }).success).toBe(true);
    for (const bad of ['../..', 'acme/..', './x', 'acme', 'a/b/c', 'acme/web?x=1']) {
      expect(components.partial().safeParse({ repoFullName: bad }).success, bad).toBe(false);
    }
  });

  it('links must be http(s) — no javascript: URLs', () => {
    expect(components.partial().safeParse({ liveUrl: 'https://app.example.com' }).success).toBe(true);
    expect(components.partial().safeParse({ liveUrl: 'javascript:alert(1)' }).success).toBe(false);
    expect(ENTITIES.content.create.partial().safeParse({ url: 'javascript:alert(1)' }).success).toBe(false);
  });

  it('unknown fields such as teamId are dropped, never saved', () => {
    const r = ENTITIES.deals.create.safeParse({ title: 'Deal', teamId: 'other-company', createdById: 'x' });
    expect(r.success).toBe(true);
    expect(r.success && 'teamId' in r.data).toBe(false);
    expect(r.success && 'createdById' in r.data).toBe(false);
  });

  it('brand assets are size-limited', () => {
    expect(ENTITIES.brand.create.safeParse({ name: 'Logo', value: 'x'.repeat(300_001) }).success).toBe(false);
  });

  it('sales targets need a valid period', () => {
    const t = ENTITIES.targets.create;
    expect(t.safeParse({ period: '2026-11', amountCents: 100 }).success).toBe(true);
    expect(t.safeParse({ period: '2026-Q4', amountCents: 100 }).success).toBe(true);
    expect(t.safeParse({ period: 'next month', amountCents: 100 }).success).toBe(false);
  });
});

describe('business rules (guards)', () => {
  const member = { isManager: false };
  const manager = { isManager: true };

  it('only managers link GitHub repos', () => {
    const guard = ENTITIES.components.guard!;
    expect(guard(member, null, { repoFullName: 'acme/secret' })).toMatch(/Only Admins/);
    expect(guard(manager, null, { repoFullName: 'acme/secret' })).toBeNull();
    // editing other fields of a component with an existing repo is fine for members
    expect(guard(member, { repoFullName: 'acme/web' }, { name: 'Web', repoFullName: 'acme/web' })).toBeNull();
  });

  it('documents cannot be approved by editing them', () => {
    const guard = ENTITIES.docs.guard!;
    expect(guard(member, { status: 'draft' }, { status: 'approved' })).toMatch(/Approve/);
    expect(guard(member, { status: 'approved' }, { status: 'approved', title: 'x' })).toBeNull();
  });

  it('new tickets get a response deadline from their priority', () => {
    const urgent: Record<string, unknown> = { priority: 'urgent' };
    const low: Record<string, unknown> = { priority: 'low' };
    ENTITIES.tickets.prepare!(urgent);
    ENTITIES.tickets.prepare!(low);
    const hours = (d: Record<string, unknown>) => ((d.slaDueAt as Date).getTime() - Date.now()) / 3_600_000;
    expect(Math.round(hours(urgent))).toBe(4);
    expect(Math.round(hours(low))).toBe(72);
  });
});

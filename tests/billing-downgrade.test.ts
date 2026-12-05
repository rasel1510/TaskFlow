import type Stripe from 'stripe';
import { beforeEach, describe, expect, it, vi } from 'vitest';

const { db, stripe, viewer } = vi.hoisted(() => ({
  viewer: vi.fn(),
  db: {
    user: { findFirst: vi.fn(), findUnique: vi.fn(), updateMany: vi.fn() },
    team: { findUnique: vi.fn(), findMany: vi.fn(), updateMany: vi.fn() },
    $transaction: vi.fn(),
  },
  stripe: {
    subscriptions: { list: vi.fn(), cancel: vi.fn(), retrieve: vi.fn() },
  },
}));

vi.mock('@/auth', () => ({ auth: viewer }));
vi.mock('@/lib/prisma', () => ({ default: db }));
vi.mock('@/lib/workspaces', () => ({ activeWorkspace: async () => ({ kind: 'company', id: 'team' }) }));
vi.mock('@/lib/stripe', () => ({ stripe, readEnv: () => 'mocked-secret' }));

import { GET, POST } from '@/api/billing/route';
import { fulfilCheckoutSession } from '@/lib/billing';

const downgrade = (teamId = 'team') => POST(new Request('http://localhost/api/billing', {
  method: 'POST',
  body: JSON.stringify({ action: 'downgrade_to_basic', teamId }),
}));

beforeEach(() => {
  vi.resetAllMocks();
  viewer.mockResolvedValue({ user: { id: 'admin' } });
  db.user.findFirst.mockResolvedValue({ id: 'admin', teamId: 'team', role: 'Admin', plan: 'pro' });
  db.user.findUnique.mockResolvedValue({ id: 'payer', stripeCustomerId: 'cus_payer', pendingTeamPlan: null });
  db.team.findUnique.mockResolvedValue({ id: 'team', kind: 'company', plan: 'pro', billingUserId: 'payer' });
  db.team.findMany.mockResolvedValue([{ id: 'team' }]);
  db.team.updateMany.mockResolvedValue({ count: 1 });
  db.$transaction.mockImplementation(run => run(db));
  stripe.subscriptions.list.mockImplementation(async function* () {
    yield { id: 'sub_other', status: 'active', metadata: { teamId: 'other' } };
    yield { id: 'sub_unrelated', status: 'active', metadata: {}, items: { data: [{ price: { id: 'price_other' } }] } };
    yield { id: 'sub_pro', status: 'active', cancel_at_period_end: true, metadata: { teamId: 'team' } };
  });
  stripe.subscriptions.cancel.mockResolvedValue({ status: 'canceled' });
});

describe('workspace plan downgrade', () => {
  it('cancels only the billed workspace subscription before committing Basic for the whole team', async () => {
    const response = await downgrade();
    expect(response.status).toBe(200);
    expect((await response.json()).data).toMatchObject({ teamId: 'team', plan: 'basic', subscriptionStatus: 'canceled' });
    expect(stripe.subscriptions.list).toHaveBeenCalledWith(expect.objectContaining({ customer: 'cus_payer' }));
    expect(stripe.subscriptions.cancel).toHaveBeenCalledExactlyOnceWith('sub_pro', { invoice_now: false, prorate: false });
    expect(stripe.subscriptions.cancel.mock.invocationCallOrder[0]).toBeLessThan(db.team.updateMany.mock.invocationCallOrder[0]);
    expect(db.user.updateMany).toHaveBeenCalledWith({ where: { teamId: 'team' }, data: { plan: 'basic', subscriptionStatus: 'canceled' } });
  });

  it('leaves the workspace plan alone if Stripe cancellation fails', async () => {
    const log = vi.spyOn(console, 'error').mockImplementation(() => {});
    stripe.subscriptions.cancel.mockRejectedValue(new Error('Stripe unavailable'));
    try {
      expect((await downgrade()).status).toBe(500);
      expect(db.$transaction).not.toHaveBeenCalled();
    } finally {
      log.mockRestore();
    }
  });

  it('does not act on a previously opened workspace', async () => {
    expect((await downgrade('other')).status).toBe(409);
    expect(stripe.subscriptions.list).not.toHaveBeenCalled();
  });

  it('returns the company plan over a stale user mirror and preserves receipts', async () => {
    db.user.findFirst.mockResolvedValue({
      id: 'admin', teamId: 'team', plan: 'pro',
      team: { kind: 'company', plan: 'basic', subscriptionStatus: 'canceled' },
      invoices: [{ invoiceNumber: 'INV-1', planName: 'Pro Plan', status: 'paid' }],
    });
    const response = await GET(new Request('http://localhost/api/billing'));
    expect((await response.json()).data).toMatchObject({
      plan: 'basic', hasAccess: true, paymentMethod: null,
      invoices: [{ invoiceNumber: 'INV-1', planName: 'Pro Plan' }],
    });
  });

  it('does not restore Pro from a checkout whose subscription has ended', async () => {
    stripe.subscriptions.retrieve.mockResolvedValue({ status: 'canceled' });
    const checkout = {
      id: 'cs_test', client_reference_id: 'admin', mode: 'subscription',
      status: 'complete', payment_status: 'paid', subscription: 'sub_pro',
    } as Stripe.Checkout.Session;
    expect(await fulfilCheckoutSession(checkout, 'admin')).toBe(false);
    expect(db.$transaction).not.toHaveBeenCalled();
  });
});

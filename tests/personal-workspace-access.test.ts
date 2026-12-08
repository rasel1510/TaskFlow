import { beforeEach, describe, expect, it, vi } from 'vitest';
import { activeWorkspace, listWorkspaces, personalNoInvitesResponse, readOnlyResponseFor, switchWorkspace } from '@/lib/workspaces';

const db = vi.hoisted(() => ({
  user: vi.fn(), updateUser: vi.fn(), team: vi.fn(), membership: vi.fn(), memberships: vi.fn(), project: vi.fn(),
}));

vi.mock('@/lib/prisma', () => ({ default: {
  user: { findUnique: db.user, update: db.updateUser },
  team: { findUnique: db.team },
  teamMembership: { findUnique: db.membership, findMany: db.memberships },
  project: { findUnique: db.project },
} }));
vi.mock('@/lib/redis', () => ({ default: { del: vi.fn(async () => {}), delPattern: vi.fn(async () => {}) } }));

const owner = { id: 'owner', email: 'owner@example.com', role: 'SUPER_ADMIN', teamId: 'personal-id', pendingTeamPlan: 'free' };
const personal = { id: 'personal-id', name: 'Personal', kind: 'personal', personalOwnerId: owner.id, trialEndsAt: new Date(0), freeAccess: 'declined' };
const company = { ...personal, id: 'company-id', name: 'Company', kind: 'company', personalOwnerId: null };

beforeEach(() => {
  vi.resetAllMocks();
  db.user.mockResolvedValue(owner);
  db.team.mockResolvedValue(personal);
  db.project.mockResolvedValue({ teamId: personal.id });
});

describe('Super Admin personal workspace access', () => {
  it('reports unlimited access consistently in the active workspace, switcher, and switch response', async () => {
    db.memberships.mockResolvedValue([{ role: 'Admin', team: personal }, { role: 'Member', team: company }]);
    db.membership.mockResolvedValue({ role: 'Admin', team: personal });
    const unlimited = { state: 'unlimited', trialEndsAt: null, daysLeft: null, writable: true };

    expect(await activeWorkspace(personal.id, owner.id)).toMatchObject(unlimited);
    expect((await listWorkspaces(owner.id)).workspaces).toMatchObject([unlimited, { state: 'company' }]);
    expect(await switchWorkspace(owner.id, personal.id)).toMatchObject(unlimited);
    expect(db.updateUser).toHaveBeenCalledWith(expect.objectContaining({ data: expect.objectContaining({ plan: 'free' }) }));
  });

  it('permits writes only for the Super Admin owner and keeps personal invitation rules', async () => {
    expect(await readOnlyResponseFor('project', 'company-id', owner.id)).toBeNull();
    expect(await readOnlyResponseFor(null, personal.id, owner.id)).toBeNull();
    expect((await readOnlyResponseFor('project', personal.id, 'other-super-admin'))?.status).toBe(403);
    expect((await personalNoInvitesResponse(personal.id))?.status).toBe(403);

    db.user.mockResolvedValue({ ...owner, role: 'Admin' });
    const blocked = await readOnlyResponseFor('project', personal.id, owner.id);
    expect(blocked?.status).toBe(403);
    expect(await blocked?.json()).toMatchObject({ error: { code: 'TRIAL_ENDED' } });
  });

  it('keeps active trials and approved free use for regular users', async () => {
    db.user.mockResolvedValue({ ...owner, role: 'Admin' });
    db.team.mockResolvedValueOnce({ ...personal, trialEndsAt: new Date(Date.now() + 60_000) });
    expect(await activeWorkspace(personal.id, owner.id)).toMatchObject({ state: 'trial', daysLeft: 1, writable: true });
    db.team.mockResolvedValueOnce({ ...personal, freeAccess: 'approved' });
    expect(await activeWorkspace(personal.id, owner.id)).toMatchObject({ state: 'free', writable: true });
  });
});

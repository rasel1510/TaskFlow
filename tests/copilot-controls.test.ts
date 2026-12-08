import { afterEach, describe, expect, it, vi } from 'vitest';
import { confirmDeletion, prepareDeletion, readDeletionTicket } from '@/api/copilot/deletion';
import { handleCopilotPreferences, parseCopilotCommand } from '@/api/copilot/personalization';

const db = vi.hoisted(() => ({
  user: { findUnique: vi.fn() },
  project: { findMany: vi.fn(), findFirst: vi.fn(), delete: vi.fn() },
  task: { findMany: vi.fn(), findFirst: vi.fn(), delete: vi.fn() },
  notification: { deleteMany: vi.fn() },
  codeLink: { updateMany: vi.fn() },
  timeEntry: { updateMany: vi.fn() },
  sprint: { deleteMany: vi.fn() },
  deal: { deleteMany: vi.fn() },
  changeRequest: { deleteMany: vi.fn() },
  paymentMilestone: { deleteMany: vi.fn() },
  shareLink: { deleteMany: vi.fn() },
  $executeRaw: vi.fn(),
  copilotProfile: { findUnique: vi.fn(), upsert: vi.fn(), deleteMany: vi.fn() },
  $transaction: vi.fn(),
}));

vi.mock('@/lib/prisma', () => ({ default: db }));
vi.mock('@/lib/redis', () => ({ default: { delPattern: vi.fn(), del: vi.fn() } }));
vi.mock('@/lib/projectProgress', () => ({ recomputeProjectProgress: vi.fn() }));
vi.mock('@/lib/workspaces', () => ({ readOnlyResponse: vi.fn() }));

const scope = { userId: 'creator', workspaceId: 'workspace', conversationId: 'thread' };
const updatedAt = new Date('2026-12-07T08:00:00Z');
afterEach(() => {
  vi.resetAllMocks();
  vi.useRealTimers();
});

describe('FlowAi permanent deletion', () => {
  it('resolves task numbers in the creator’s scope and binds confirmation to account, workspace, chat, and expiry', async () => {
    vi.useFakeTimers();
    db.task.findMany.mockResolvedValue([{ id: 'task-id', title: 'An exact task', updatedAt }]);
    const review = await prepareDeletion('task', 'TF-101', scope);
    const token = review.confirmation!.token;
    expect(db.task.findMany).toHaveBeenCalledWith(expect.objectContaining({
      where: { AND: [expect.objectContaining({ creatorId: scope.userId }), expect.any(Object)] },
      take: 2,
    }));
    expect(readDeletionTicket(token, scope)?.id).toBe('task-id');
    expect(readDeletionTicket(token, { ...scope, userId: 'someone-else' })).toBeNull();
    expect(readDeletionTicket(token, { ...scope, workspaceId: 'another-workspace' })).toBeNull();
    expect(readDeletionTicket(token, { ...scope, conversationId: 'another-chat' })).toBeNull();
    expect(readDeletionTicket(token.replace(/^[\w-]/, c => c === 'A' ? 'B' : 'A'), scope)).toBeNull();
    expect(db.task.delete).not.toHaveBeenCalled();
    vi.setSystemTime(Date.now() + 5 * 60_000);
    expect(readDeletionTicket(token, scope)).toBeNull();
  });

  it('hard-deletes only the confirmed task version and removes dangling references', async () => {
    db.task.findMany.mockResolvedValue([{ id: 'task-id', title: 'An exact task', updatedAt }]);
    const review = await prepareDeletion('task', 'TF-101', scope);
    db.user.findUnique.mockResolvedValue({ teamId: scope.workspaceId });
    db.task.findFirst.mockResolvedValueOnce({ title: 'An exact task', projectId: null }).mockResolvedValueOnce(null);
    db.$transaction.mockImplementation(run => run(db));

    const result = await confirmDeletion(review.confirmation!.token, scope);
    expect(result.deleted).toEqual({ kind: 'task', id: 'task-id' });
    expect(db.task.delete).toHaveBeenCalledWith(expect.objectContaining({
      where: expect.objectContaining({ id: 'task-id', creatorId: scope.userId, updatedAt }),
    }));
    expect(db.notification.deleteMany).toHaveBeenCalledWith({ where: { taskId: 'task-id' } });
    expect(db.codeLink.updateMany).toHaveBeenCalledWith({ where: { taskId: 'task-id' }, data: { taskId: null } });
    expect((await confirmDeletion(review.confirmation!.token, scope)).deleted).toBeUndefined();
    expect(db.task.delete).toHaveBeenCalledOnce();
  });

  it('deletes the creator’s project and its linked records only after confirmation', async () => {
    const project = { id: 'project-id', name: 'Project', updatedAt, _count: { tasks: 2 } };
    db.project.findMany.mockResolvedValue([project]);
    const review = await prepareDeletion('project', 'Project', scope);
    expect(review.confirmation?.taskCount).toBe(2);
    expect(db.project.delete).not.toHaveBeenCalled();
    db.user.findUnique.mockResolvedValue({ teamId: scope.workspaceId });
    db.project.findFirst.mockResolvedValue(project);
    db.$transaction.mockImplementation(run => run(db));

    expect((await confirmDeletion(review.confirmation!.token, scope)).deleted).toEqual({ kind: 'project', id: project.id });
    expect(db.project.delete).toHaveBeenCalledWith(expect.objectContaining({
      where: { id: project.id, ownerId: scope.userId, teamId: scope.workspaceId, updatedAt },
    }));
    expect(db.deal.deleteMany).toHaveBeenCalledWith({ where: { teamId: scope.workspaceId, projectId: project.id } });
    expect(db.sprint.deleteMany).toHaveBeenCalledWith({ where: { teamId: scope.workspaceId, projectId: project.id } });
    expect(db.$executeRaw.mock.calls.map(([sql]) => sql.join(''))).toEqual(expect.arrayContaining([
      expect.stringContaining('DELETE FROM "Notification"'), expect.stringContaining('DELETE FROM "TimeEntry"'),
      expect.stringContaining('DELETE FROM "CodeLink"'), expect.stringContaining('DELETE FROM "Proposal"'),
    ]));
    expect(db.task.findFirst).not.toHaveBeenCalled();
  });

  it('requires another review when the number of project tasks changes before confirmation', async () => {
    const project = { id: 'project-id', name: 'Project', updatedAt, _count: { tasks: 2 } };
    db.project.findMany.mockResolvedValue([project]);
    const review = await prepareDeletion('project', 'Project', scope);
    db.user.findUnique.mockResolvedValue({ teamId: scope.workspaceId });
    db.project.findFirst.mockResolvedValue({ ...project, _count: { tasks: 3 } });
    db.$transaction.mockImplementation(run => run(db));

    expect((await confirmDeletion(review.confirmation!.token, scope)).reply).toContain('no longer valid');
    expect(db.project.delete).not.toHaveBeenCalled();
  });
});

describe('FlowAi personalization', () => {
  it('saves and clears reply preferences for the authenticated user and current workspace', async () => {
    const save = parseCopilotCommand('Remember my preferences: Reply in Bangla.');
    const clear = parseCopilotCommand('Clear my preferences');
    if (save?.type !== 'savePreferences' || clear?.type !== 'clearPreferences') throw new Error('Commands were not parsed');
    const personalScope = { userId: scope.userId, workspaceId: scope.workspaceId };
    await handleCopilotPreferences(save, scope);
    await handleCopilotPreferences(clear, scope);

    expect(db.copilotProfile.upsert).toHaveBeenCalledWith(expect.objectContaining({
      create: expect.objectContaining({ ...personalScope, preferences: 'Reply in Bangla.' }),
    }));
    expect(db.copilotProfile.deleteMany).toHaveBeenCalledWith({ where: expect.objectContaining(personalScope) });
    expect(db.copilotProfile.upsert.mock.calls[0][0].create).not.toHaveProperty('conversationId');
    expect(parseCopilotCommand('Can you please delete the project named “CRM Launch”')).toEqual({
      type: 'delete', kind: 'project', reference: 'CRM Launch',
    });
    expect(parseCopilotCommand('Tell me how to delete a project')).toBeNull();
  });
});

import { afterEach, describe, expect, it, vi } from 'vitest';
import { createProjectForFlowAi } from '@/lib/mcp/project-tool';
import { runFlowSyncAgent } from '@/lib/mcp/agent';

const mocks = vi.hoisted(() => ({
  user: vi.fn(),
  create: vi.fn(),
  readOnly: vi.fn(),
  workspace: vi.fn(),
  invalidate: vi.fn(),
}));
vi.mock('@/lib/prisma', () => ({ default: {
  user: { findUnique: mocks.user },
  project: { create: mocks.create },
} }));
vi.mock('@/lib/workspaces', () => ({ readOnlyResponse: mocks.readOnly, activeWorkspace: mocks.workspace }));
vi.mock('@/lib/tenant', () => ({ getOrProvisionUserTeam: vi.fn() }));
vi.mock('@/lib/redis', () => ({ default: { delPattern: mocks.invalidate } }));
vi.mock('@/lib/mcp/tools', () => ({ MCP_TOOL_DEFINITIONS: [], executeMcpTool: vi.fn() }));

const context = { userId: 'owner', expectedWorkspaceId: 'active-workspace' };

afterEach(() => {
  vi.resetAllMocks();
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
});

describe('FlowAi project creation', () => {
  it('lets a Super Admin create projects in their own unlimited personal workspace', async () => {
    mocks.user.mockResolvedValue({ role: 'Super Admin', teamId: 'active-workspace' });
    mocks.workspace.mockResolvedValueOnce({ state: 'unlimited' }).mockResolvedValueOnce({ state: 'company' });
    mocks.create.mockResolvedValue({ id: 'personal-project', name: 'Personal project', dueDate: null });

    expect((await createProjectForFlowAi({ name: 'Personal project' }, context)).isError).toBeUndefined();
    expect((await createProjectForFlowAi({ name: 'Company project' }, context)).isError).toBe(true);
    expect(mocks.workspace).toHaveBeenCalledWith('active-workspace', 'owner');
    expect(mocks.create).toHaveBeenCalledOnce();
  });

  it('creates a name-only project in the active workspace with the signed-in user as owner', async () => {
    mocks.user.mockResolvedValue({ role: 'Project Manager', teamId: 'active-workspace' });
    mocks.create.mockResolvedValue({ id: 'project-1', name: 'CRM launch', dueDate: null });

    const result = await createProjectForFlowAi({ name: ' CRM launch ', ownerId: 'other-user', teamId: 'other-workspace' }, context);

    expect(result.isError).toBeUndefined();
    expect(mocks.create).toHaveBeenCalledWith(expect.objectContaining({
      data: expect.objectContaining({
        name: 'CRM launch', description: '', dueDate: undefined, ownerId: 'owner',
        teamId: 'active-workspace', members: { create: { userId: 'owner', role: 'Admin' } },
      }),
    }));
    expect(mocks.invalidate).toHaveBeenCalledWith('projects:*');
  });

  it('saves supplied optional fields and reports the project update from the agent loop', async () => {
    mocks.user.mockResolvedValue({ role: 'Admin', teamId: 'active-workspace' });
    mocks.create.mockResolvedValue({ id: 'project-2', name: 'CRM launch', dueDate: new Date('2026-12-31') });
    vi.stubEnv('OPENROUTER_API_KEY', 'test-key');
    const argumentsJson = JSON.stringify({
      name: 'CRM launch', description: 'Migrate customer records', dueDate: '2026-12-31',
    });
    const fetchModel = vi.fn()
      .mockResolvedValueOnce(Response.json({ choices: [{ message: { tool_calls: ['create', 'duplicate'].map(id => ({
        id, function: { name: 'create_project', arguments: argumentsJson },
      })) } }] }))
      .mockResolvedValueOnce(Response.json({ choices: [{ message: { content: '' } }] }));
    vi.stubGlobal('fetch', fetchModel);
    const activity = vi.fn();

    const result = await runFlowSyncAgent([{ role: 'user', content: 'Create a project.' }], context, { onActivity: activity });

    const payload = JSON.parse(fetchModel.mock.calls[0][1].body);
    expect(payload.tools[0].function.parameters.required).toEqual(['name']);
    expect(mocks.create).toHaveBeenCalledWith(expect.objectContaining({
      data: expect.objectContaining({ description: 'Migrate customer records', dueDate: new Date('2026-12-31') }),
    }));
    expect(mocks.create).toHaveBeenCalledOnce();
    expect(activity).toHaveBeenCalledWith({
      type: 'tool', step: { id: 0, label: 'Create project', kind: 'action', status: 'success', changedTasks: false, changedProjects: true },
    });
    expect(result.reply).toBe('Created project "CRM launch" due 2026-12-31.');
  });

  it.each([
    { name: '', description: 'No title' },
    { name: 'CRM', dueDate: '2026-02-30' },
  ])('rejects invalid project fields before any write', async args => {
    const result = await createProjectForFlowAi(args, context);
    expect(result.isError).toBe(true);
    expect(mocks.create).not.toHaveBeenCalled();
  });

  it('blocks members, workspace switches, and read-only workspaces', async () => {
    mocks.user
      .mockResolvedValueOnce({ role: 'Member', teamId: 'active-workspace' })
      .mockResolvedValueOnce({ role: 'Admin', teamId: 'other-workspace' })
      .mockResolvedValueOnce({ role: 'Admin', teamId: 'active-workspace' });
    mocks.readOnly.mockResolvedValueOnce(Response.json({
      error: { code: 'TRIAL_ENDED', message: 'The workspace is read-only.' },
    }, { status: 403 }));

    for (let attempt = 0; attempt < 3; attempt++) {
      expect((await createProjectForFlowAi({ name: 'CRM' }, context)).isError).toBe(true);
    }
    expect(mocks.create).not.toHaveBeenCalled();
  });
});

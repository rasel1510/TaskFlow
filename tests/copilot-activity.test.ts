import { afterEach, describe, expect, it, vi } from 'vitest';
import { NextRequest } from 'next/server';
import { POST } from '@/api/copilot/route';
import { GET as getHistory } from '@/api/copilot/history';
import { COPILOT_STREAM_TYPE, parseDeletionReply, readCopilotStream, type CopilotEvent } from '@/lib/copilot-activity';
import { runFlowSyncAgent } from '@/lib/mcp/agent';
import { executeMcpTool } from '@/lib/mcp/tools';

const db = vi.hoisted(() => ({
  user: { findUnique: vi.fn() },
  copilotConversation: { create: vi.fn(), update: vi.fn(), findFirst: vi.fn(), findMany: vi.fn() },
  copilotTurn: { update: vi.fn() },
  project: { findMany: vi.fn(), delete: vi.fn() },
  $transaction: vi.fn(),
}));

vi.mock('@/lib/mcp/tools', () => ({ MCP_TOOL_DEFINITIONS: [], executeMcpTool: vi.fn() }));
vi.mock('@/auth', () => ({ auth: async () => ({ user: { id: 'test-user' } }) }));
vi.mock('@/lib/prisma', () => ({ default: db }));
vi.mock('@/lib/abuseGuard', () => ({ overLimit: async () => false, HOUR: 3600000 }));
vi.mock('@/lib/workspaces', () => ({ readOnlyResponse: async () => null }));

afterEach(() => {
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
  vi.resetAllMocks();
});

describe('FlowAi activity', () => {
  it('decodes events split across lines and UTF-8 byte boundaries', async () => {
    const expected: CopilotEvent[] = [
      { type: 'phase', label: 'Reading your request' },
      { type: 'result', data: { reply: 'There’s one overdue task.', createdTasks: [] } },
    ];
    const bytes = new TextEncoder().encode(expected.map(event => JSON.stringify(event)).join('\n'));
    const stream = new ReadableStream<Uint8Array>({
      start(controller) {
        for (const byte of bytes) controller.enqueue(Uint8Array.of(byte));
        controller.close();
      },
    });
    const onEvent = vi.fn();

    await readCopilotStream(stream, onEvent);

    expect(onEvent.mock.calls.map(([event]) => event)).toEqual(expected);
  });

  it('cancels the reader when a streamed error ends the request', async () => {
    const cancel = vi.fn();
    const stream = new ReadableStream<Uint8Array>({
      start(controller) {
        controller.enqueue(new TextEncoder().encode('{"type":"error","message":"Service unavailable"}\n'));
      },
      cancel,
    });

    await expect(readCopilotStream(stream, event => {
      if (event.type === 'error') throw new Error(event.message);
    })).rejects.toThrow('Service unavailable');
    expect(cancel).toHaveBeenCalledOnce();
  });

  it('reports a real tool before and after execution without exposing its input or output', async () => {
    vi.stubEnv('OPENROUTER_API_KEY', 'test-only');
    vi.stubGlobal('fetch', vi.fn()
      .mockResolvedValueOnce(Response.json({ choices: [{ message: { reasoning_content: 'Private model reasoning', tool_calls: [{
        id: 'call-1', function: { name: 'list_tasks', arguments: '{"search":"private task text"}' },
      }, {
        id: 'call-2', function: { name: 'list_projects', arguments: '{}' },
      }] } }] }))
      .mockResolvedValueOnce(Response.json({ choices: [{ message: { content: 'I found your task.' } }] })));
    const onActivity = vi.fn();
    vi.mocked(executeMcpTool).mockImplementationOnce(async () => {
      expect(onActivity).toHaveBeenLastCalledWith({ type: 'tool', step: { id: 0, label: 'Search tasks', kind: 'search', status: 'running' } });
      return { content: [{ type: 'text', text: 'Private tool output', data: [{ title: 'Private task' }] }] };
    }).mockResolvedValueOnce({ content: [{ type: 'text', text: 'Private project output', data: [] }] });

    const result = await runFlowSyncAgent([{ role: 'user', content: 'Find my task' }], {}, { onActivity });

    expect(onActivity.mock.calls.map(([event]) => event)).toEqual([
      { type: 'phase', label: 'Reading your request' },
      { type: 'plan', steps: [
        { id: 0, label: 'Search tasks', kind: 'search', status: 'pending' },
        { id: 1, label: 'Search projects', kind: 'search', status: 'pending' },
      ] },
      { type: 'tool', step: { id: 0, label: 'Search tasks', kind: 'search', status: 'running' } },
      { type: 'tool', step: { id: 0, label: 'Search tasks', kind: 'search', status: 'success', changedTasks: false, detail: 'Workspace search returned 1 record.' } },
      { type: 'tool', step: { id: 1, label: 'Search projects', kind: 'search', status: 'running' } },
      { type: 'tool', step: { id: 1, label: 'Search projects', kind: 'search', status: 'success', changedTasks: false, detail: 'Workspace search returned 0 records.' } },
      { type: 'phase', label: 'Preparing a response' },
    ]);
    expect(result.reply).toBe('I found your task.');
  });

  it('starts the HTTP stream before the agent completes and returns a final result', async () => {
    vi.stubEnv('OPENROUTER_API_KEY', 'test-only');
    let resolveModel!: (response: Response) => void;
    vi.stubGlobal('fetch', vi.fn(() => new Promise<Response>(resolve => { resolveModel = resolve; })));
    const response = await POST(new NextRequest('http://localhost/api/copilot', {
      method: 'POST',
      headers: { Accept: COPILOT_STREAM_TYPE, 'Content-Type': 'application/json' },
      body: JSON.stringify({ messages: [{ role: 'user', content: 'Find my task' }] }),
    }));

    expect(response.headers.get('content-type')).toContain(COPILOT_STREAM_TYPE);
    const reader = response.body!.getReader();
    const decoder = new TextDecoder();
    expect(JSON.parse(decoder.decode((await reader.read()).value)))
      .toEqual({ type: 'phase', label: 'Reading your request' });

    resolveModel(Response.json({ choices: [{ message: { content: 'I found your task.' } }] }));
    expect(JSON.parse(decoder.decode((await reader.read()).value)))
      .toEqual({ type: 'result', data: { reply: 'I found your task.', createdTasks: [] } });
    expect((await reader.read()).done).toBe(true);
  });

  it('reads the selected conversation with both user and workspace scope', async () => {
    db.user.findUnique.mockResolvedValue({ name: 'Jess Example', teamId: 'test-workspace' });
    db.copilotConversation.findFirst.mockResolvedValue(null);
    const response = await getHistory(new NextRequest('http://localhost/api/copilot/history?conversationId=another-user'));

    expect(response.status).toBe(404);
    expect(db.copilotConversation.findFirst).toHaveBeenCalledWith(expect.objectContaining({
      where: { id: 'another-user', userId: 'test-user', workspaceId: 'test-workspace' },
    }));
  });

  it('rejects deletion confirmation attached to a different prompt before storing a turn', async () => {
    db.user.findUnique.mockResolvedValue({ name: 'Jess Example', teamId: 'test-workspace' });
    const response = await POST(new NextRequest('http://localhost/api/copilot', {
      method: 'POST',
      headers: { Accept: COPILOT_STREAM_TYPE, 'Content-Type': 'application/json' },
      body: JSON.stringify({ saveHistory: true, conversationId: 'mychat', deletionToken: 'untrusted', messages: [
        { role: 'user', content: 'List my tasks' },
      ] }),
    }));
    expect(response.status).toBe(400);
    expect(db.copilotConversation.update).not.toHaveBeenCalled();
  });

  it('recognizes direct chat approval without treating qualified or negated replies as approval', () => {
    expect(parseDeletionReply('yes delete it')).toEqual({ action: 'confirm', explicit: true });
    expect(parseDeletionReply(' Yes, delete it. ')).toEqual({ action: 'confirm', explicit: true });
    expect(parseDeletionReply('yes, but only the tasks')).toBeNull();
    expect(parseDeletionReply('no, don’t delete it')).toMatchObject({ action: 'cancel' });
    expect(parseDeletionReply('delete it?')).toBeNull();
  });

  it('streams the workspace search before returning a confirmation and keeps the activity in history', async () => {
    const updatedAt = new Date('2026-12-07T08:00:00Z');
    db.user.findUnique.mockResolvedValue({ name: 'Jess Example', teamId: 'test-workspace' });
    db.copilotConversation.update.mockResolvedValue({ id: 'mychat', title: 'Project review', updatedAt, turns: [] });
    let completeSearch!: (rows: unknown[]) => void;
    db.project.findMany.mockImplementation(() => new Promise(resolve => { completeSearch = resolve; }));
    const response = await POST(new NextRequest('http://localhost/api/copilot', {
      method: 'POST', headers: { Accept: COPILOT_STREAM_TYPE, 'Content-Type': 'application/json' },
      body: JSON.stringify({ saveHistory: true, conversationId: 'mychat', messages: [{ role: 'user', content: 'Delete project CRM' }] }),
    }));
    const reader = response.body!.getReader();
    const decoder = new TextDecoder();
    const next = async () => JSON.parse(decoder.decode((await reader.read()).value));
    expect((await next()).type).toBe('conversation');
    const searchStep = { id: 0, label: 'Searching for the project', kind: 'search' };
    expect(await next()).toEqual({ type: 'plan', steps: [{ ...searchStep, status: 'pending' }] });
    expect(await next()).toEqual({ type: 'tool', step: { ...searchStep, status: 'running' } });
    completeSearch([{ id: 'project-1', name: 'CRM', updatedAt, _count: { tasks: 4 } }]);
    const completedSearch = { ...searchStep, status: 'success', detail: 'Found an eligible match and requested your approval.' };
    expect(await next()).toEqual({ type: 'tool', step: completedSearch });
    const review = await next();
    expect(review).toMatchObject({ type: 'confirmDeletion', data: { kind: 'project', name: 'CRM', taskCount: 4 } });
    expect((await next()).type).toBe('result');
    expect(db.project.delete).not.toHaveBeenCalled();
    expect(db.copilotTurn.update).toHaveBeenCalledWith(expect.objectContaining({
      data: expect.objectContaining({ steps: [completedSearch] }),
    }));

    db.$transaction.mockResolvedValue({ name: 'CRM', projectId: null });
    const approval = await POST(new NextRequest('http://localhost/api/copilot', {
      method: 'POST', headers: { Accept: COPILOT_STREAM_TYPE, 'Content-Type': 'application/json' },
      body: JSON.stringify({ saveHistory: true, conversationId: 'mychat', deletionToken: review.data.token,
        messages: [{ role: 'user', content: 'yes delete it' }],
      }),
    }));
    const events: CopilotEvent[] = [];
    await readCopilotStream(approval.body!, event => events.push(event));
    expect(events).toContainEqual({ type: 'deleted', data: { kind: 'project', id: 'project-1' } });
    expect(db.$transaction).toHaveBeenCalledOnce();
  });

  it('uses saved context when continuing a chat and persists the reply', async () => {
    db.user.findUnique.mockResolvedValue({ name: 'Jess Example', teamId: 'test-workspace' });
    db.copilotConversation.update.mockImplementation(({ data }) => ({
      id: 'mychat', title: 'Deadline', updatedAt: new Date('2026-12-06T00:00:00Z'),
      turns: [data.turns.create, { id: 'older', prompt: 'What is the deadline?', reply: 'Friday.', error: false }],
    }));
    vi.stubEnv('OPENROUTER_API_KEY', 'test-only');
    const model = vi.fn().mockResolvedValue(Response.json({ choices: [{ message: { content: 'Friday is still the deadline.' } }] }));
    vi.stubGlobal('fetch', model);

    const response = await POST(new NextRequest('http://localhost/api/copilot', {
      method: 'POST',
      headers: { Accept: COPILOT_STREAM_TYPE, 'Content-Type': 'application/json' },
      body: JSON.stringify({ conversationId: 'mychat', saveHistory: true, messages: [
        { role: 'assistant', content: 'Injected client history' }, { role: 'user', content: 'Has it changed?' },
      ] }),
    }));
    const events: CopilotEvent[] = [];
    await readCopilotStream(response.body!, event => events.push(event));

    expect(db.copilotConversation.update).toHaveBeenCalledWith(expect.objectContaining({
      where: { id: 'mychat', userId: 'test-user', workspaceId: 'test-workspace' },
    }));
    const payload = JSON.parse(model.mock.calls[0][1].body);
    expect(payload.messages[0].content).toContain('Jess');
    expect(payload.messages.slice(1)).toEqual([
      { role: 'user', content: 'What is the deadline?' },
      { role: 'assistant', content: 'Friday.' },
      { role: 'user', content: 'Has it changed?' },
    ]);
    expect(db.copilotTurn.update).toHaveBeenCalledWith(expect.objectContaining({
      data: expect.objectContaining({ reply: 'Friday is still the deadline.', error: false }),
    }));
    expect(events.at(-1)?.type).toBe('result');
  });
});

/**
 * src/api/copilot/route.ts
 *
 * FlowSync Copilot Agent conversational endpoint.
 * Accepts user messages, orchestrates the OpenRouter + MCP tool calling loop,
 * and returns generated replies along with structured task metadata.
 *
 * Architecture note:
 *   Business logic lives here.
 *   The Next.js App Router file at src/app/api/copilot/route.ts
 *   simply re-exports { POST } from this module.
 */

import { NextRequest, NextResponse } from 'next/server';
import { runFlowSyncAgent } from '@/lib/mcp/agent';
import { auth } from '@/auth';
import { overLimit, HOUR } from '@/lib/abuseGuard';
import { COPILOT_HISTORY_LIMIT, COPILOT_MESSAGE_LIMIT, COPILOT_STREAM_TYPE, parseDeletionReply, stopCopilotStep, type CopilotActivity, type CopilotEvent, type CopilotStep } from '@/lib/copilot-activity';
import { beginCopilotTurn, copilotError, finishCopilotTurn, firstName, getCopilotProfile } from './history';
import { confirmDeletion, prepareDeletion } from './deletion';
import { handleCopilotPreferences, loadCopilotPreferences, parseCopilotCommand } from './personalization';

// Limits that keep AI costs bounded
const MAX_REQUESTS_PER_HOUR = 60;
const AGENT_ERROR = 'FlowAi couldn’t answer right now. Please try again.';

export async function POST(request: NextRequest) {
  try {
    let body: {
      messages?: Array<{ role: 'user' | 'assistant'; content: string }>;
      currentProjectId?: string | null;
      saveHistory?: boolean;
      conversationId?: string;
      deletionToken?: string;
    };

    try {
      body = await request.json();
    } catch {
      return NextResponse.json(
        { success: false, message: 'Invalid JSON request payload', status: 400 },
        { status: 400 }
      );
    }

    const { messages, currentProjectId, conversationId, saveHistory, deletionToken } = body;

    if (!Array.isArray(messages) || messages.length === 0) {
      return NextResponse.json(
        { success: false, message: 'Messages array is required and cannot be empty.', status: 400 },
        { status: 400 }
      );
    }

    // Authenticate user session
    let sessionUserId: string | undefined;
    let sessionUserEmail: string | undefined;
    try {
      const session = await auth();
      sessionUserId = session?.user?.id as string | undefined;
      sessionUserEmail = session?.user?.email as string | undefined;
    } catch {}

    // Require a signed-in user — prevents anonymous use of paid LLM credits and tools
    if (!sessionUserId) {
      return NextResponse.json(
        { success: false, message: 'Authentication required. Please sign in to use FlowAi.', status: 401 },
        { status: 401 }
      );
    }

    // Bounded conversation size and per-person hourly limit (stops runaway AI spend)
    const trimmed = messages
      .filter(m => m && (m.role === 'user' || m.role === 'assistant') && typeof m.content === 'string')
      .slice(-COPILOT_HISTORY_LIMIT)
      .map(m => ({ role: m.role, content: m.content.slice(0, COPILOT_MESSAGE_LIMIT) }));
    if (trimmed.length === 0) {
      return NextResponse.json({ success: false, message: 'Messages array is required and cannot be empty.', status: 400 }, { status: 400 });
    }
    if (await overLimit('copilot', sessionUserId, MAX_REQUESTS_PER_HOUR, HOUR)) {
      return NextResponse.json(
        { success: false, message: 'You’ve reached the FlowAi limit for this hour. Please try again later.', status: 429 },
        { status: 429 }
      );
    }

    const streaming = request.headers.get('accept')?.includes(COPILOT_STREAM_TYPE);
    const persist = saveHistory === true && streaming;
    const profile = persist ? await getCopilotProfile(sessionUserId) : null;
    if (persist && !profile) return copilotError('Please sign in to use FlowAi.', 401);
    const prompt = trimmed.at(-1);
    const deletionReply = prompt?.role === 'user' ? parseDeletionReply(prompt.content) : null;
    if (persist && (prompt?.role !== 'user' || !prompt.content.trim() ||
        (conversationId !== undefined && (typeof conversationId !== 'string' || !/^[a-z0-9]{1,64}$/i.test(conversationId))))) {
      return copilotError('A message and a valid conversation are required.', 400);
    }
    if (deletionToken !== undefined && (!persist || !conversationId || typeof deletionToken !== 'string' ||
        !deletionToken || deletionToken.length > 2100 || !deletionReply)) {
      return copilotError('Confirm the deletion in the same FlowAi conversation.', 400);
    }

    const context = { userId: sessionUserId, userEmail: sessionUserEmail, expectedWorkspaceId: profile?.teamId };
    const options = { currentProjectId: currentProjectId || null, preferredName: profile ? firstName(profile.name) : undefined };
    let savedTurn: Awaited<ReturnType<typeof beginCopilotTurn>> | undefined;
    if (profile && prompt) {
      try {
        savedTurn = await beginCopilotTurn(sessionUserId, profile.teamId, conversationId, prompt.content.trim());
      } catch (error) {
        if (error && typeof error === 'object' && 'code' in error && error.code === 'P2025') {
          return copilotError('This conversation is unavailable in your workspace.', 404);
        }
        throw error;
      }
    }

    if (streaming) {
      const turn = savedTurn;
      const history = turn && prompt ? [
        ...turn.turns.filter(item => item.id !== turn.turnId).flatMap(turn => [
          { role: 'user' as const, content: turn.prompt },
          ...(turn.reply && !turn.error ? [{ role: 'assistant' as const, content: turn.reply.slice(0, COPILOT_MESSAGE_LIMIT) }] : []),
        ]).slice(1 - COPILOT_HISTORY_LIMIT),
        { role: 'user' as const, content: prompt.content },
      ] : trimmed;
      const encoder = new TextEncoder();
      const cancelled = new AbortController();
      const signal = AbortSignal.any([request.signal, cancelled.signal]);
      const stream = new ReadableStream<Uint8Array>({
        async start(controller) {
          const emit = (event: CopilotEvent) => {
            if (!signal.aborted) controller.enqueue(encoder.encode(JSON.stringify(event) + '\n'));
          };
          const steps: CopilotStep[] = [];
          const recordActivity = (event: CopilotActivity) => {
            if (event.type === 'plan') {
              for (const step of event.steps) steps[step.id] = step;
            } else if (event.type === 'tool') {
              steps[event.step.id] = event.step;
            }
            emit(event);
          };

          try {
            if (savedTurn) emit({ type: 'conversation', data: { ...savedTurn.summary, updatedAt: savedTurn.summary.updatedAt.toISOString() } });
            const command = turn && prompt ? parseCopilotCommand(prompt.content) : null;
            const scope = turn && profile ? { userId: sessionUserId, workspaceId: profile.teamId, conversationId: turn.summary.id } : null;
            if (turn && scope && (command || deletionToken || deletionReply?.explicit)) {
              signal.throwIfAborted();
              const deleting = Boolean(deletionToken && deletionReply?.action === 'confirm');
              const action: CopilotStep | null = !deletionToken && command?.type === 'delete' && command.reference
                ? { id: 0, kind: 'search', label: command.kind === 'project' ? 'Searching for the project' : 'Searching for the task', status: 'pending' }
                : deleting ? { id: 0, kind: 'action', label: 'Verify approval and delete the item', status: 'pending' } : null;
              if (action) {
                recordActivity({ type: 'plan', steps: [action] });
                recordActivity({ type: 'tool', step: { ...action, status: 'running' } });
              }
              const outcome = deletionReply
                ? deletionToken
                  ? deletionReply.action === 'confirm' ? await confirmDeletion(deletionToken, scope) : { reply: 'Deletion canceled.' }
                  : { reply: 'There’s no deletion awaiting confirmation in this chat. Ask me to delete the item again to review it.' }
                : command?.type === 'delete' ? command.reference
                  ? await prepareDeletion(command.kind, command.reference, scope)
                  : { reply: 'Which item should I delete? Include its exact name, task number, or ID.' }
                : { reply: await handleCopilotPreferences(command!, scope) };
              const deleted = 'deleted' in outcome ? outcome.deleted : undefined;
              const confirmation = 'confirmation' in outcome ? outcome.confirmation : undefined;
              if (action) recordActivity({ type: 'tool', step: {
                ...action,
                status: deleting && !deleted ? 'error' : 'success',
                detail: deleting ? (deleted ? 'The approved deletion was committed.' : 'No item was deleted.')
                  : confirmation ? 'Found an eligible match and requested your approval.' : 'No item was sent for approval.',
              } });
              if (deleted) emit({ type: 'deleted', data: deleted });
              await finishCopilotTurn(turn.turnId, outcome.reply, false, steps, []);
              if (confirmation) emit({ type: 'confirmDeletion', data: confirmation });
              emit({ type: 'result', data: { reply: outcome.reply, createdTasks: [] } });
              return;
            }
            const preferences = scope ? await loadCopilotPreferences(scope).catch(() => undefined) : undefined;
            const result = await runFlowSyncAgent(history, context, {
              ...options,
              preferences,
              signal,
              onActivity: recordActivity,
            });
            const { createdTasks } = result;
            const reply = result.reply || (savedTurn ? 'FlowAi finished without a written response.' : '');
            if (savedTurn) await finishCopilotTurn(savedTurn.turnId, reply, false, steps, createdTasks);
            emit({ type: 'result', data: { reply, createdTasks } });
          } catch (error) {
            if (savedTurn) {
              const message = signal.aborted ? 'The response was interrupted.' : AGENT_ERROR;
              await finishCopilotTurn(savedTurn.turnId, message, true,
                steps.map(stopCopilotStep), []).catch(() => {});
            }
            if (!signal.aborted) {
              console.error('Copilot Agent error:', error);
              emit({ type: 'error', message: AGENT_ERROR });
            }
          } finally {
            if (!cancelled.signal.aborted) controller.close();
          }
        },
        cancel(reason) {
          cancelled.abort(reason);
        },
      });

      return new Response(stream, {
        headers: {
          'Content-Type': `${COPILOT_STREAM_TYPE}; charset=utf-8`,
          'Cache-Control': 'no-store, no-transform',
        },
      });
    }

    const result = await runFlowSyncAgent(trimmed, context, options);

    return NextResponse.json({
      success: true,
      data: result,
      status: 200,
    });
  } catch (error: unknown) {
    // Details stay in the server log; the person sees a plain message
    console.error('Copilot Agent error:', error);
    return NextResponse.json(
      { success: false, message: AGENT_ERROR, status: 500 },
      { status: 500 }
    );
  }
}

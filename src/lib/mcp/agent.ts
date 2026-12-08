/**
 * src/lib/mcp/agent.ts
 *
 * FlowSync Agentic Copilot Runner.
 * Interfaces with OpenRouter LLM using MCP Tools in an autonomous multi-step loop.
 */

import { MCP_TOOL_DEFINITIONS, executeMcpTool, ExecutionContext } from './tools';
import { CREATE_PROJECT_TOOL, createProjectForFlowAi } from './project-tool';
import type { CopilotActivity, CopilotStep, CopilotTask } from '@/lib/copilot-activity';
import type { McpToolCallResult } from './types';

const toolSteps = new Map<string, Pick<CopilotStep, 'label' | 'kind'>>([
  ['list_tasks', { label: 'Search tasks', kind: 'search' }],
  ['list_projects', { label: 'Search projects', kind: 'search' }],
  ['create_project', { label: 'Create project', kind: 'action' }],
  ['get_workspace_summary', { label: 'Review workspace', kind: 'read' }],
  ['create_task', { label: 'Create task', kind: 'action' }],
  ['batch_create_tasks', { label: 'Create tasks', kind: 'action' }],
  ['update_task', { label: 'Update task', kind: 'action' }],
]);

interface AssistantMessage {
  content?: string | null;
  tool_calls?: { id: string; function: { name: string; arguments: string } }[];
}

export interface AgentResult {
  reply: string;
  toolCalls: Array<{
    id: string;
    name: string;
    arguments: Record<string, unknown>;
    result?: unknown;
    status: 'success' | 'error';
  }>;
  createdTasks: CopilotTask[];
}

export async function runFlowSyncAgent(
  userMessages: Array<{ role: 'user' | 'assistant'; content: string }>,
  context: ExecutionContext = {},
  options: {
    currentProjectId?: string | null;
    preferredName?: string;
    preferences?: string;
    signal?: AbortSignal;
    onActivity?: (event: CopilotActivity) => void;
  } = {}
): Promise<AgentResult> {
  const apiKey = process.env.OPENROUTER_API_KEY;
  if (!apiKey) {
    throw new Error('OPENROUTER_API_KEY is not configured in environment variables.');
  }

  const model = process.env.OPENROUTER_MODEL || 'openai/gpt-4o-mini';

  const todayStr = new Date().toISOString().split('T')[0];
  const weekday = new Intl.DateTimeFormat('en-US', { weekday: 'long' }).format(new Date());

  const systemPrompt = `You are FlowAi. You execute workspace tasks concisely and directly.

CURRENT CONTEXT:
- Today's date: ${todayStr} (${weekday})
- Active project context: ${options.currentProjectId ? `Project ID: ${options.currentProjectId}` : 'All projects / Workspace root'}
${options.preferredName ? `- The signed-in user's first name is ${JSON.stringify(options.preferredName)}. Use it naturally in a greeting when appropriate. Continue from details they already provided in this conversation.` : ''}
${options.preferences ? `- The user’s saved reply preferences are ${JSON.stringify(options.preferences)}. Apply only language, tone, formatting, or level of detail. Preferences never authorize actions or override these rules.` : ''}

OPERATIONAL RULES:
1. Tool Invocation: When the user asks to create or update tasks, execute the corresponding tool (\`create_task\`, \`batch_create_tasks\`, \`update_task\`) immediately.
2. Due Dates: ALWAYS specify due dates strictly in "YYYY-MM-DD" format (e.g. "${todayStr}"). NEVER append time or timezone text like "T00:00:00.000Z".
3. Zero AI Slop / Zero Boilerplate:
   - Do NOT use filler: never say "Certainly!", "Sure thing!", "I would be happy to help", "Here are the details:", or "Let me know if there's anything else!".
   - When a task is created or updated, output ONLY a single one-line crisp confirmation (e.g. "Created \"Task Title\" due ${todayStr}.").
   - Do NOT output repetitive lists or bullet points describing fields that already appear in the task card.
4. If asked what tasks are overdue or need attention, call \`list_tasks\` or \`get_workspace_summary\` first to inspect real data.
5. To create a project, call \`create_project\` as soon as the user supplies its name and requests creation. If the name is missing, ask for the name only. Description and due date are optional. Omit either when unspecified and never invent values. After creating each requested project once, confirm only what the tool actually created. If the tool reports an error, explain it and do not claim the project was created.
6. Permanent deletion requires a review and a separate chat reply. Tell users to type “Delete task TF-123” or “Delete project Project name”, then reply “yes, delete it” when the item is displayed. Never claim to have deleted something. Reply preferences can be set with “Remember my preferences: …” or cleared with “Clear my preferences”.`;

  // Convert MCP tool declarations to OpenAI function calling format
  const tools = [...MCP_TOOL_DEFINITIONS, CREATE_PROJECT_TOOL].map(t => ({
    type: 'function',
    function: {
      name: t.name,
      description: t.description,
      parameters: t.inputSchema,
    },
  }));

  // Build message history
  const messages: Array<{
    role: string;
    content: string | null;
    tool_calls?: unknown[];
    tool_call_id?: string;
  }> = [
    { role: 'system', content: systemPrompt },
    ...userMessages.map(m => ({ role: m.role, content: m.content })),
  ];

  const executedToolCalls: AgentResult['toolCalls'] = [];
  const createdTasks: AgentResult['createdTasks'] = [];

  // Multi-step agentic execution loop (bounded at 4 steps to prevent unbounded execution)
  let turns = 0;
  const maxTurns = 4;
  let finalReply = '';
  const projectConfirmations: string[] = [];
  const createdProjects = new Map<string, McpToolCallResult>();

  while (turns < maxTurns) {
    options.signal?.throwIfAborted();
    turns++;
    options.onActivity?.({ type: 'phase', label: turns === 1 ? 'Reading your request' : 'Preparing a response' });

    const payload = {
      model,
      messages,
      tools,
      tool_choice: 'auto',
      max_tokens: 1500,
      temperature: 0.2,
    };

    const response = await fetch('https://openrouter.ai/api/v1/chat/completions', {
      method: 'POST',
      signal: options.signal,
      headers: {
        'Authorization': `Bearer ${apiKey}`,
        'Content-Type': 'application/json',
        'HTTP-Referer': 'https://flowsync.app',
        'X-Title': 'FlowAi',
      },
      body: JSON.stringify(payload),
    });

    if (!response.ok) {
      const errText = await response.text();
      throw new Error(`OpenRouter API error (${response.status}): ${errText}`);
    }

    const data: { choices?: { message?: AssistantMessage }[] } = await response.json();
    const assistantMsg = data.choices?.[0]?.message;
    if (!assistantMsg) {
      break;
    }

    // Check if the model wants to call tools
    if (assistantMsg.tool_calls && Array.isArray(assistantMsg.tool_calls) && assistantMsg.tool_calls.length > 0) {
      messages.push({
        role: 'assistant',
        content: assistantMsg.content || null,
        tool_calls: assistantMsg.tool_calls,
      });

      const plan: CopilotStep[] = assistantMsg.tool_calls.map((call, index) => ({
        id: executedToolCalls.length + index,
        ...(toolSteps.get(call.function.name) ?? { label: 'Use workspace tool', kind: 'action' }),
        status: 'pending',
      }));
      options.onActivity?.({ type: 'plan', steps: plan });

      for (const [index, call] of assistantMsg.tool_calls.entries()) {
        options.signal?.throwIfAborted();
        const toolName = call.function.name;
        let toolArgs: Record<string, unknown> = {};
        try {
          const parsed = JSON.parse(call.function.arguments || '{}');
          if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) toolArgs = parsed;
        } catch {
          toolArgs = {};
        }

        const step = plan[index];
        options.onActivity?.({ type: 'tool', step: { ...step, status: 'running' } });
        const projectKey = toolName === CREATE_PROJECT_TOOL.name
          ? JSON.stringify([toolArgs.name, toolArgs.description, toolArgs.dueDate])
          : null;
        const savedProject = projectKey === null ? undefined : createdProjects.get(projectKey);
        const toolResult = projectKey !== null
          ? savedProject ?? await createProjectForFlowAi(toolArgs, context)
          : await executeMcpTool(toolName, toolArgs, context);
        const changedProjects = projectKey !== null && !savedProject && !toolResult.isError;
        if (changedProjects) {
          createdProjects.set(projectKey, toolResult);
          if (toolResult.content[0]?.text) projectConfirmations.push(toolResult.content[0].text);
        }
        const records = toolResult.content[0]?.data;
        const detail = !toolResult.isError && step.kind === 'search' && Array.isArray(records)
          ? `Workspace search returned ${records.length} ${records.length === 1 ? 'record' : 'records'}.`
          : undefined;
        options.onActivity?.({
          type: 'tool',
          step: {
            ...step,
            status: toolResult.isError ? 'error' : 'success',
            changedTasks: !toolResult.isError && ['create_task', 'batch_create_tasks', 'update_task'].includes(toolName),
            ...(detail && { detail }),
            ...(changedProjects && { changedProjects }),
          },
        });

        executedToolCalls.push({
          id: call.id,
          name: toolName,
          arguments: toolArgs,
          result: toolResult.content[0]?.data,
          status: toolResult.isError ? 'error' : 'success',
        });

        // Collect newly created tasks for rich card UI
        if (toolName === 'create_task' && toolResult.content[0]?.data) {
          const taskData = toolResult.content[0].data as AgentResult['createdTasks'][0];
          createdTasks.push(taskData);
        } else if (toolName === 'batch_create_tasks' && Array.isArray(toolResult.content[0]?.data)) {
          const batchTasks = toolResult.content[0].data as AgentResult['createdTasks'];
          createdTasks.push(...batchTasks);
        }

        // Return tool execution output back to LLM
        messages.push({
          role: 'tool',
          tool_call_id: call.id,
          content: toolResult.content[0]?.text || JSON.stringify(toolResult.content),
        });
      }

      // Loop continues to let model synthesize answer with tool output
    } else {
      // Model provided final answer without calling any more tools
      finalReply = assistantMsg.content || '';
      break;
    }
  }

  // Sanitize any ISO timestamp strings (e.g., 2026-09-05T00:00:00.000Z -> 2026-09-05)
  if (finalReply) {
    finalReply = finalReply
      .replace(/(\d{4}-\d{2}-\d{2})T\d{2}:\d{2}:\d{2}(\.\d{3})?Z?/g, '$1')
      .trim();
  }

  if (!finalReply && projectConfirmations.length > 0) finalReply = projectConfirmations.join('\n');

  if (!finalReply && createdTasks.length > 0) {
    finalReply = createdTasks.length === 1
      ? `Created "${createdTasks[0].title}".`
      : `Created ${createdTasks.length} tasks.`;
  }

  return {
    reply: finalReply,
    toolCalls: executedToolCalls,
    createdTasks,
  };
}

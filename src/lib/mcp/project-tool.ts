import { z } from 'zod';
import { createOwnedProject, invalidateProjectCaches } from '@/api/projects/create';
import { CreateProjectSchema } from '@/lib/validators';
import type { ExecutionContext } from './tools';
import type { McpToolCallResult, McpToolDefinition } from './types';

export const CREATE_PROJECT_TOOL: McpToolDefinition = {
  name: 'create_project',
  description: 'Create a project in the signed-in user’s active FlowSync workspace. Only the project name is required.',
  inputSchema: {
    type: 'object',
    required: ['name'],
    properties: {
      name: { type: 'string', description: 'Project name supplied by the user, up to 100 characters.' },
      description: { type: 'string', description: 'Optional. Include only when supplied by the user.' },
      dueDate: { type: 'string', description: 'Optional. Use a valid YYYY-MM-DD date if the user requested a deadline.' },
    },
  },
};

const projectArgs = z.object({
  name: z.string().trim().min(1, 'Please provide a project name.').max(100, 'The project name must be 100 characters or fewer.'),
  description: CreateProjectSchema.shape.description.nullish(),
  dueDate: z.preprocess(value => {
    if (typeof value === 'string') return value.trim() || undefined;
    return value ?? undefined;
  }, z.iso.date().refine(date => date >= '2000-01-01' && date <= '2100-12-31').optional()),
});

function error(message: string): McpToolCallResult {
  return { isError: true, content: [{ type: 'text', text: message }] };
}

export async function createProjectForFlowAi(args: Record<string, unknown>, context: ExecutionContext): Promise<McpToolCallResult> {
  if (!context.userId) return error('Please sign in to create a project.');
  const parsed = projectArgs.safeParse(args);
  if (!parsed.success) {
    const issue = parsed.error.issues[0];
    if (issue?.path[0] === 'name' && typeof args.name !== 'string') return error('Please provide a project name.');
    return error(issue?.path[0] === 'dueDate'
      ? 'Please provide a valid project due date in YYYY-MM-DD format, or leave it out.'
      : issue?.message ?? 'Please provide a project name.');
  }

  try {
    const result = await createOwnedProject(context.userId, {
      ...parsed.data, description: parsed.data.description ?? undefined,
    }, context.expectedWorkspaceId);
    if (!result.ok) return error(result.error.message);
    await invalidateProjectCaches();
    const { id, name, dueDate } = result.project;
    const date = dueDate?.toISOString().slice(0, 10) ?? null;
    return {
      content: [{ type: 'text', text: `Created project "${name}"${date ? ` due ${date}` : ''}.`, data: { id, name, dueDate: date } }],
    };
  } catch (cause) {
    console.error('FlowAi project creation failed:', cause);
    return error('Couldn’t create the project. Check Projects before trying again.');
  }
}

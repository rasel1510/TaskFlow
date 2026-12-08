export const COPILOT_STREAM_TYPE = 'application/x-ndjson';
export const COPILOT_MESSAGE_LIMIT = 4000;
export const COPILOT_HISTORY_LIMIT = 30;

export function parseDeletionReply(text: string) {
  const reply = text.trim().toLowerCase().replace(/\s+/g, ' ').replace(/[.!]+$/, '');
  if (/^(?:(?:yes|go ahead),? )?(?:please )?(?:confirm (?:the )?deletion|(?:permanently )?delete (?:it|that))(?:,? please)?$/.test(reply)) {
    return { action: 'confirm' as const, explicit: true };
  }
  if (/^(?:(?:no),? )?(?:cancel (?:the )?deletion|do not delete (?:it|that)|don['’]t delete (?:it|that))$/.test(reply)) {
    return { action: 'cancel' as const, explicit: true };
  }
  if (/^(?:yes(?:,? please)?|go ahead|yes,? go ahead)$/.test(reply)) return { action: 'confirm' as const, explicit: false };
  if (/^(?:no(?:,? thanks)?|cancel)$/.test(reply)) return { action: 'cancel' as const, explicit: false };
  return null;
}

export interface CopilotTask {
  id: string;
  taskNumber: string | null;
  title: string;
  status: string;
  priority: string;
  dueDate: string | null;
  projectName?: string;
}

export interface CopilotStep {
  id: number;
  label: string;
  status: 'pending' | 'running' | 'success' | 'error';
  kind?: 'search' | 'read' | 'action';
  detail?: string;
  changedTasks?: boolean;
  changedProjects?: boolean;
}

export interface CopilotConversation {
  id: string;
  title: string;
  updatedAt: string;
}

export interface CopilotTurn {
  id: string;
  prompt: string;
  reply: string | null;
  error: boolean;
  steps: CopilotStep[];
  createdTasks: CopilotTask[];
}

export type CopilotActivity =
  | { type: 'phase'; label: string }
  | { type: 'plan'; steps: CopilotStep[] }
  | { type: 'tool'; step: CopilotStep };

export function stopCopilotStep(step: CopilotStep): CopilotStep {
  if (step.status === 'pending') return { ...step, status: 'error', detail: 'This step did not run.' };
  if (step.status === 'running') return { ...step, status: 'error' };
  return step;
}

export type CopilotEvent = CopilotActivity
  | { type: 'confirmDeletion'; data: { kind: 'project' | 'task'; name: string; token: string; taskCount?: number } }
  | { type: 'deleted'; data: { kind: 'project' | 'task'; id: string } }
  | { type: 'conversation'; data: CopilotConversation }
  | { type: 'result'; data: { reply: string; createdTasks: CopilotTask[] } }
  | { type: 'error'; message: string };

export async function readCopilotStream(stream: ReadableStream<Uint8Array>, onEvent: (event: CopilotEvent) => void) {
  const reader = stream.getReader();
  const decoder = new TextDecoder();
  let pending = '';

  try {
    while (true) {
      const { done, value } = await reader.read();
      pending += done ? decoder.decode() : decoder.decode(value, { stream: true });
      const lines = pending.split('\n');
      pending = lines.pop() ?? '';
      for (const line of lines) {
        if (line.trim()) onEvent(JSON.parse(line) as CopilotEvent);
      }
      if (done) {
        if (pending.trim()) onEvent(JSON.parse(pending) as CopilotEvent);
        break;
      }
    }
  } finally {
    await reader.cancel().catch(() => {});
    reader.releaseLock();
  }
}

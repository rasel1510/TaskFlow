import { createHash } from 'node:crypto';
import prisma from '@/lib/prisma';

const MAX_PREFERENCE_LENGTH = 600;
interface PersonalScope { userId: string; workspaceId: string | null }

function profileKey({ userId, workspaceId }: PersonalScope) {
  const id = createHash('sha256').update(JSON.stringify([userId, workspaceId])).digest('hex');
  return { id, userId, workspaceId };
}

export async function loadCopilotPreferences(scope: PersonalScope) {
  return (await prisma.copilotProfile.findUnique({
    where: profileKey(scope),
    select: { preferences: true },
  }))?.preferences;
}

export function parseCopilotCommand(prompt: string) {
  const text = prompt.trim();
  const preference = text.match(/^(?:please\s+)?(?:remember (?:my )?(?:reply )?preferences?\s*:\s*|remember that (?:i prefer|i want you to)\s+)([\s\S]+)$/i);
  if (preference) return { type: 'savePreferences' as const, preferences: preference[1].trim() };
  if (/^(?:please\s+)?(?:clear|forget) (?:my )?(?:reply )?preferences[.!]?$/i.test(text)) return { type: 'clearPreferences' as const };
  if (/^(?:what (?:are my (?:reply )?preferences|do you remember about me)|show (?:my )?(?:reply )?preferences)[?.!]?$/i.test(text)) return { type: 'showPreferences' as const };
  const deletion = text.match(/^(?:(?:(?:can|could|would) you|i want (?:you )?to)\s+)?(?:please\s+)?(?:permanently\s+)?delete(?:\s+(?:the|my|a))?\s+(project|task)\b(?:\s+(?:called|named|with (?:the )?(?:number|id)))?\s*([\s\S]*)$/i);
  if (deletion) {
    const reference = deletion[2].trim().replace(/^(?:"([^"]+)"|'([^']+)'|“([^”]+)”)$/, (_match, a, b, c) => a ?? b ?? c);
    return { type: 'delete' as const, kind: deletion[1].toLowerCase() === 'project' ? 'project' as const : 'task' as const, reference };
  }
  return null;
}

export async function handleCopilotPreferences(command: Exclude<NonNullable<ReturnType<typeof parseCopilotCommand>>, { type: 'delete' }>, scope: PersonalScope) {
  if (command.type === 'savePreferences') {
    if (!command.preferences || command.preferences.length > MAX_PREFERENCE_LENGTH) {
      return 'Use between 1 and 600 characters to describe your preferred language, tone, or reply format.';
    }
    const key = profileKey(scope);
    await prisma.copilotProfile.upsert({
      where: key,
      create: { ...key, preferences: command.preferences },
      update: { preferences: command.preferences },
      select: { id: true },
    });
    return 'I’ll use these reply preferences in your FlowAi chats in this workspace.';
  }
  if (command.type === 'clearPreferences') {
    await prisma.copilotProfile.deleteMany({ where: profileKey(scope) });
    return 'I cleared your saved reply preferences in this workspace.';
  }
  const preferences = await loadCopilotPreferences(scope);
  return preferences ? 'Your saved reply preferences: ' + preferences : 'You haven’t saved any reply preferences in this workspace.';
}

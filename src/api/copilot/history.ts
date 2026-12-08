import { NextRequest, NextResponse } from 'next/server';
import { randomUUID } from 'node:crypto';
import type { Prisma } from '@prisma/client';
import { auth } from '@/auth';
import prisma from '@/lib/prisma';
import { COPILOT_HISTORY_LIMIT, type CopilotStep, type CopilotTask } from '@/lib/copilot-activity';

const PAGE_SIZE = 30;
const conversationSelect = { id: true, title: true, updatedAt: true } as const;
const turnSelect = { id: true, createdAt: true, prompt: true, reply: true, error: true, steps: true, createdTasks: true } as const;

export async function getCopilotProfile(userId: string) {
  return prisma.user.findUnique({ where: { id: userId }, select: { name: true, teamId: true } });
}

export function copilotResponse<T>(data: T, nextCursor?: string | null) {
  return NextResponse.json({ success: true, data, status: 200, meta: { nextCursor } }, {
    headers: { 'Cache-Control': 'private, no-store' },
  });
}

export function copilotError(message: string, status: number) {
  return NextResponse.json({ success: false, message, status }, {
    status,
    headers: { 'Cache-Control': 'private, no-store' },
  });
}

function parseCursor(value: string | null) {
  if (!value) return null;
  const [time, id, extra] = value.split('~');
  const date = new Date(time);
  if (extra || !id || !/^[a-z0-9]{1,64}$/i.test(id) || !Number.isFinite(date.getTime())) return null;
  return { date, id };
}

export async function GET(request: NextRequest) {
  try {
    const userId = (await auth())?.user?.id;
    if (!userId) return copilotError('Please sign in to view your FlowAi chats.', 401);
    const profile = await getCopilotProfile(userId);
    if (!profile) return copilotError('Please sign in to view your FlowAi chats.', 401);
    const scope = { userId, workspaceId: profile.teamId };
    const params = request.nextUrl.searchParams;
    const conversationId = params.get('conversationId');
    const cursor = parseCursor(params.get('cursor'));

    if (conversationId) {
      const conversation = await prisma.copilotConversation.findFirst({
        where: { id: conversationId, ...scope },
        select: {
          ...conversationSelect,
          turns: {
            where: cursor ? { OR: [{ createdAt: { lt: cursor.date } }, { createdAt: cursor.date, id: { lt: cursor.id } }] } : {},
            orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
            take: PAGE_SIZE + 1,
            select: turnSelect,
          },
        },
      });
      if (!conversation) return copilotError('This conversation is unavailable in your workspace.', 404);
      const { turns, ...summary } = conversation;
      const page = turns.slice(0, PAGE_SIZE);
      const last = page.at(-1);
      return copilotResponse({ conversation: summary, turns: page.reverse().map(turn => ({
        id: turn.id,
        prompt: turn.prompt,
        reply: turn.reply,
        error: turn.error,
        steps: turn.steps ?? [],
        createdTasks: turn.createdTasks ?? [],
      })) }, turns.length > PAGE_SIZE && last ? last.createdAt.toISOString() + '~' + last.id : null);
    }

    const rows = await prisma.copilotConversation.findMany({
      where: { ...scope, ...(cursor && { OR: [{ updatedAt: { lt: cursor.date } }, { updatedAt: cursor.date, id: { lt: cursor.id } }] }) },
      orderBy: [{ updatedAt: 'desc' }, { id: 'desc' }],
      take: PAGE_SIZE + 1,
      select: conversationSelect,
    });
    const conversations = rows.slice(0, PAGE_SIZE);
    const last = conversations.at(-1);
    return copilotResponse({ conversations, firstName: firstName(profile.name) },
      rows.length > PAGE_SIZE && last ? last.updatedAt.toISOString() + '~' + last.id : null);
  } catch (error) {
    console.error('FlowAi history error:', error);
    return copilotError('Couldn’t load your FlowAi history. Please try again.', 500);
  }
}

export function firstName(name: string) {
  return name.trim().match(/^[\p{L}\p{M}]+(?:[-’'][\p{L}\p{M}]+)*/u)?.[0].slice(0, 40) ?? '';
}

export async function beginCopilotTurn(userId: string, workspaceId: string | null, conversationId: string | undefined, prompt: string) {
  const scope = { userId, workspaceId };
  const turnId = randomUUID().replaceAll('-', '');
  const turnsToCreate = { create: { id: turnId, prompt } };
  const select = {
    ...conversationSelect,
    turns: {
      orderBy: [{ createdAt: 'desc' as const }, { id: 'desc' as const }],
      take: COPILOT_HISTORY_LIMIT,
      select: { id: true, prompt: true, reply: true, error: true },
    },
  };
  const conversation = conversationId
    ? await prisma.copilotConversation.update({
      where: { id: conversationId, ...scope },
      data: { updatedAt: new Date(), turns: turnsToCreate },
      select,
    })
    : await prisma.copilotConversation.create({
      data: { ...scope, title: prompt.replace(/\s+/g, ' ').slice(0, 100), turns: turnsToCreate },
      select,
    });

  const { turns, ...summary } = conversation;
  return { summary, turnId, turns: turns.reverse() };
}

export async function finishCopilotTurn(id: string, reply: string, error: boolean, steps: CopilotStep[], createdTasks: CopilotTask[]) {
  const data: Prisma.CopilotTurnUpdateInput = {
    reply, error,
    steps: steps.map(({ id, label, status, kind, detail }) => ({
      id, label, status, ...(kind && { kind }), ...(detail && { detail }),
    })),
    createdTasks: createdTasks.map(task => ({ ...task, projectName: task.projectName ?? '' })),
  };
  await prisma.copilotTurn.update({ where: { id }, data, select: { id: true } });
}

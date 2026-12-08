import { createHmac, timingSafeEqual } from 'node:crypto';
import type { Prisma } from '@prisma/client';
import { z } from 'zod';
import prisma from '@/lib/prisma';
import redisCache from '@/lib/redis';
import { recomputeProjectProgress } from '@/lib/projectProgress';
import { readOnlyResponse } from '@/lib/workspaces';

const ticketSchema = z.object({
  kind: z.enum(['project', 'task']), id: z.string().min(1), userId: z.string(),
  workspaceId: z.string().nullable(), conversationId: z.string(),
  updatedAt: z.iso.datetime(), expiresAt: z.number(), taskCount: z.number().int().nonnegative().optional(),
});
type Ticket = z.infer<typeof ticketSchema>;
type Scope = Pick<Ticket, 'userId' | 'workspaceId' | 'conversationId'>;
type Kind = Ticket['kind'];
const expired = 'This confirmation is no longer valid. Ask FlowAi to delete the item again.';
const notFound = 'No matching item you created was found in this workspace. Check the exact name, task number, or ID.';

function signature(data: string) {
  const secret = process.env.AUTH_SECRET || process.env.NEXTAUTH_SECRET;
  if (!secret) throw new Error('FlowAi deletion requires an authentication secret');
  return createHmac('sha256', secret).update('flowai-delete:v2:').update(data).digest();
}

export function readDeletionTicket(token: string, scope: Scope) {
  if (!/^[\w-]{1,2000}\.[\w-]{43}$/.test(token)) return null;
  const [data, signed] = token.split('.');
  const received = Buffer.from(signed, 'base64url');
  const expected = signature(data);
  if (received.length !== expected.length || !timingSafeEqual(received, expected)) return null;

  try {
    const parsed = ticketSchema.safeParse(JSON.parse(Buffer.from(data, 'base64url').toString('utf8')));
    if (!parsed.success) return null;
    const ticket = parsed.data;
    return ticket.expiresAt > Date.now() && ticket.userId === scope.userId &&
      ticket.workspaceId === scope.workspaceId && ticket.conversationId === scope.conversationId ? ticket : null;
  } catch {
    return null;
  }
}

function taskScope(scope: Scope): Prisma.TaskWhereInput {
  return {
    creatorId: scope.userId,
    OR: [{ projectId: null }, { project: { teamId: scope.workspaceId } }],
  };
}

export async function prepareDeletion(kind: Kind, reference: string, scope: Scope) {
  if (kind === 'project' && await readOnlyResponse(scope.workspaceId, scope.userId)) return { reply: 'This workspace is read-only.' };
  const matches = kind === 'project'
    ? (await prisma.project.findMany({
      where: { ownerId: scope.userId, teamId: scope.workspaceId, OR: [{ id: reference }, { name: { equals: reference, mode: 'insensitive' } }] },
      select: { id: true, name: true, updatedAt: true, _count: { select: { tasks: true } } }, take: 2,
    })).map(({ _count, ...project }) => ({ ...project, taskCount: _count.tasks }))
    : (await prisma.task.findMany({
      where: { AND: [taskScope(scope), { OR: [{ id: reference }, { taskNumber: { equals: reference, mode: 'insensitive' } }, { title: { equals: reference, mode: 'insensitive' } }] }] },
      select: { id: true, title: true, updatedAt: true }, take: 2,
    })).map(({ title, ...task }) => ({ ...task, name: title, taskCount: undefined }));

  if (matches.length > 1) return { reply: kind === 'project' ? 'More than one project matches. Give me the exact project ID.' : 'More than one task matches. Give me the exact task number or ID.' };
  const match = matches[0];
  if (!match) return { reply: notFound };
  const ticket: Ticket = {
    ...scope, kind, id: match.id, updatedAt: match.updatedAt.toISOString(), taskCount: match.taskCount, expiresAt: Date.now() + 5 * 60_000,
  };
  const data = Buffer.from(JSON.stringify(ticket)).toString('base64url');
  return {
    reply: kind === 'project'
      ? 'I found the project you created. Review what will be deleted, then confirm in chat.'
      : 'I found the task you created. Review it, then confirm in chat to permanently delete it and its comments.',
    confirmation: { kind, name: match.name, taskCount: match.taskCount, token: data + '.' + signature(data).toString('base64url') },
  };
}

async function removeProject(tx: Prisma.TransactionClient, ticket: Ticket) {
  const where = { id: ticket.id, ownerId: ticket.userId, teamId: ticket.workspaceId, updatedAt: new Date(ticket.updatedAt) };
  const project = await tx.project.findFirst({ where, select: { id: true, name: true, _count: { select: { tasks: true } } } });
  if (!project || project._count.tasks !== ticket.taskCount) return null;

  // The database cascades the project’s tasks, comments, activity, invitations, memberships, and messages.
  // Clean up references that are stored as plain IDs before the task rows disappear.
  await tx.$executeRaw`DELETE FROM "Notification" WHERE "taskId" IN (SELECT "id" FROM "Task" WHERE "projectId" = ${project.id})`;
  const teamId = ticket.workspaceId;
  if (teamId) {
    const linked = { teamId, projectId: project.id };
    await tx.$executeRaw`DELETE FROM "CodeLink" WHERE "teamId" = ${teamId} AND "taskId" IN (SELECT "id" FROM "Task" WHERE "projectId" = ${project.id})`;
    await tx.$executeRaw`DELETE FROM "TimeEntry" WHERE "teamId" = ${teamId} AND ("projectId" = ${project.id} OR "taskId" IN (SELECT "id" FROM "Task" WHERE "projectId" = ${project.id}))`;
    await tx.sprint.deleteMany({ where: linked });
    await tx.$executeRaw`DELETE FROM "Proposal" WHERE "teamId" = ${teamId} AND "dealId" IN (SELECT "id" FROM "Deal" WHERE "teamId" = ${teamId} AND "projectId" = ${project.id})`;
    await tx.$executeRaw`UPDATE "CustomerAccount" SET "dealId" = NULL WHERE "teamId" = ${teamId} AND "dealId" IN (SELECT "id" FROM "Deal" WHERE "teamId" = ${teamId} AND "projectId" = ${project.id})`;
    await tx.deal.deleteMany({ where: linked });
    await tx.changeRequest.deleteMany({ where: linked });
    await tx.paymentMilestone.deleteMany({ where: linked });
    await tx.shareLink.deleteMany({ where: { teamId, kind: 'client_portal', targetId: project.id } });
  }
  await tx.project.delete({ where, select: { id: true } });
  return { name: project.name, projectId: null };
}

async function removeTask(tx: Prisma.TransactionClient, ticket: Ticket) {
  const where = { ...taskScope(ticket), id: ticket.id, updatedAt: new Date(ticket.updatedAt) };
  const task = await tx.task.findFirst({ where, select: { title: true, projectId: true } });
  if (!task) return null;

  await tx.task.delete({ where, select: { id: true } });
  await tx.notification.deleteMany({ where: { taskId: ticket.id } });
  await tx.codeLink.updateMany({ where: { taskId: ticket.id }, data: { taskId: null } });
  await tx.timeEntry.updateMany({ where: { taskId: ticket.id }, data: { taskId: null } });
  return { name: task.title, projectId: task.projectId };
}

export async function confirmDeletion(token: string, scope: Scope) {
  const ticket = readDeletionTicket(token, scope);
  if (!ticket) return { reply: expired };
  if (await readOnlyResponse(scope.workspaceId, scope.userId)) return { reply: 'This workspace is read-only.' };

  const result = await prisma.$transaction(async tx => {
    const owner = await tx.user.findUnique({ where: { id: scope.userId }, select: { teamId: true } });
    if (!owner || owner.teamId !== scope.workspaceId) return null;
    return ticket.kind === 'project' ? removeProject(tx, ticket) : removeTask(tx, ticket);
  }, { isolationLevel: 'Serializable', timeout: 20_000 });
  if (!result) return { reply: expired };

  await Promise.allSettled([
    result.projectId ? recomputeProjectProgress(result.projectId) : Promise.resolve(),
    ticket.kind === 'project' ? redisCache.delPattern('task:*') : redisCache.del(`task:${ticket.id}`),
    ...['tasks:*', 'projects:*', 'project:detail:*', 'reports:*', 'notifs:*'].map(key => redisCache.delPattern(key)),
  ]);
  return {
    reply: 'Permanently deleted ' + ticket.kind + ' “' + result.name + '”' + (ticket.kind === 'project' ? ' and its related records.' : '.'),
    deleted: { kind: ticket.kind, id: ticket.id },
  };
}

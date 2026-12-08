import prisma from '@/lib/prisma';
import redisCache from '@/lib/redis';
import { getOrProvisionUserTeam } from '@/lib/tenant';
import { activeWorkspace, readOnlyResponse } from '@/lib/workspaces';
import { isSuperAdmin } from '@/lib/permissions';
import type { CreateProjectInput } from '@/lib/validators';

function canCreateProject(role: string | null | undefined) {
  const normalized = role?.toLowerCase().replace(/_/g, ' ');
  return normalized === 'admin' || normalized === 'project manager';
}

function parseSafeDate(raw?: string): Date | undefined {
  if (!raw) return undefined;
  const date = new Date(raw);
  const year = date.getUTCFullYear();
  return year >= 2000 && year <= 2100 ? date : undefined;
}

function failure(status: number, code: string, message: string) {
  return { ok: false as const, status, error: { code, message } };
}

export async function createOwnedProject(
  userId: string,
  input: Pick<CreateProjectInput, 'name'> & Partial<Pick<CreateProjectInput, 'description' | 'color' | 'startDate' | 'dueDate'>>,
  expectedWorkspaceId?: string | null,
) {
  const name = input.name.trim();
  if (!name) return failure(400, 'BAD_REQUEST', 'Project name is required.');

  const user = await prisma.user.findUnique({ where: { id: userId }, select: { email: true, role: true, teamId: true } });
  if (!user) return failure(401, 'UNAUTHORIZED', 'Please sign in to create a project.');
  const canCreate = canCreateProject(user.role);
  const denied = () => failure(403, 'FORBIDDEN', 'Only Admins and Project Managers can create projects.');
  if (!canCreate && !isSuperAdmin(user)) return denied();
  if (expectedWorkspaceId !== undefined && expectedWorkspaceId !== user.teamId) {
    return failure(409, 'WORKSPACE_CHANGED', 'Your workspace changed. Open FlowAi in the active workspace and try again.');
  }

  const teamId = user.teamId ?? (await getOrProvisionUserTeam(userId))?.teamId;
  if (!teamId) return failure(503, 'WORKSPACE_UNAVAILABLE', 'Couldn’t open your workspace. Please try again.');
  if (!canCreate && (await activeWorkspace(teamId, userId))?.state !== 'unlimited') return denied();
  const readOnly = canCreate ? await readOnlyResponse(teamId, userId) : null;
  if (readOnly) {
    const { error } = await readOnly.json();
    return failure(readOnly.status, error.code, error.message);
  }

  const project = await prisma.project.create({
    data: {
      name,
      description: input.description ?? '',
      ownerId: userId,
      teamId,
      color: input.color ?? '#2563EB',
      startDate: parseSafeDate(input.startDate),
      dueDate: parseSafeDate(input.dueDate),
      lifecycleState: 'ACTIVE',
      members: { create: { userId, role: 'Admin' } },
    },
    include: {
      owner: { select: { id: true, name: true, email: true, avatar: true, role: true } },
      _count: { select: { tasks: true } },
    },
  });
  return { ok: true as const, project, role: user.role };
}

export async function invalidateProjectCaches() {
  await Promise.all([
    redisCache.delPattern('projects:*'),
    redisCache.delPattern('reports:*'),
  ]).catch(() => {});
}

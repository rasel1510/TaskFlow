import { describe, expect, it } from 'vitest';
import {
  clearWorkspaceCheckout,
  readWorkspaceLocation,
  WORKSPACE_VIEWS,
  workspaceTaskUrl,
  workspaceViewUrl,
} from '@/lib/workspaceNavigation';

const location = (path = '/app') => new URL(path, 'http://localhost:3000');

describe('workspace navigation', () => {
  it.each(WORKSPACE_VIEWS)('restores %s from the URL after a reload', view => {
    const projectId = view === 'project-detail' ? 'project-123' : undefined;
    const url = workspaceViewUrl(location(), view, projectId, projectId ? 'members' : undefined);
    const reloadedUrl = new URL(url.href);

    expect(readWorkspaceLocation(reloadedUrl.searchParams)).toEqual({
      view,
      projectId: projectId ?? null,
      taskId: null,
    });
    if (projectId) expect(reloadedUrl.searchParams.get('tab')).toBe('members');
  });

  it('supports existing project and task links and handles invalid views', () => {
    expect(readWorkspaceLocation(location('/app?projectId=project-123&taskId=task-456').searchParams))
      .toEqual({ view: 'project-detail', projectId: 'project-123', taskId: 'task-456' });
    expect(readWorkspaceLocation(location('/app?view=project-detail').searchParams).view).toBe('projects');
    expect(readWorkspaceLocation(location('/app?view=unknown').searchParams).view).toBe('dashboard');
  });

  it('clears previous page state and leaves the earlier history URL intact', () => {
    const previous = location('/app?projectId=project-123&tab=members&taskId=task-456&source=inbox#details');
    const next = workspaceViewUrl(previous, 'tasks');

    expect(next.pathname + next.search + next.hash).toBe('/app?source=inbox&view=tasks#details');
    expect(readWorkspaceLocation(previous.searchParams)).toEqual({
      view: 'project-detail', projectId: 'project-123', taskId: 'task-456',
    });
  });

  it('keeps the current page when switching or closing a task drawer', () => {
    const url = location('/app?view=tasks&taskId=old#details');
    expect(workspaceTaskUrl(url, 'new').href).toBe(location('/app?view=tasks&task=new#details').href);
    expect(workspaceTaskUrl(url, null).href).toBe(location('/app?view=tasks#details').href);
  });

  it('keeps Billing selected when cleaning up a completed checkout', () => {
    const url = location('/app?view=billing&payment_success=true&session_id=checkout&source=stripe');
    expect(clearWorkspaceCheckout(url, 'older-checkout').searchParams.get('session_id')).toBe('checkout');
    expect(clearWorkspaceCheckout(url, 'checkout').href).toBe(location('/app?view=billing&source=stripe').href);
  });
});

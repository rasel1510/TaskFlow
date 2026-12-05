export const WORKSPACE_VIEWS = [
  'dashboard', 'tasks', 'kanban', 'projects', 'project-detail', 'team', 'calendar',
  'timeline', 'reports', 'billing', 'settings', 'inbox', 'super-admin', 'engineering',
  'sales', 'marketing', 'customers', 'insights',
] as const;

export type WorkspaceView = (typeof WORKSPACE_VIEWS)[number];

const workspaceViews = new Set<string>(WORKSPACE_VIEWS);
const checkoutParams = ['payment_success', 'session_id'];

export function readWorkspaceLocation(params: Pick<URLSearchParams, 'get'>) {
  const requestedView = params.get('view');
  const projectId = params.get('projectId');
  let view = requestedView && workspaceViews.has(requestedView)
    ? requestedView as WorkspaceView
    : projectId ? 'project-detail' : 'dashboard';

  if (view === 'project-detail' && !projectId) view = 'projects';

  return {
    view,
    projectId: view === 'project-detail' ? projectId : null,
    taskId: params.get('task') || params.get('taskId'),
  };
}

export function workspaceViewUrl(current: URL, view: WorkspaceView, projectId?: string, tab?: string) {
  const url = new URL(current.href);
  const previous = readWorkspaceLocation(current.searchParams);

  if (view === 'project-detail' && !projectId) view = 'projects';
  if (previous.view === view && previous.projectId === (projectId ?? null) &&
      (tab === undefined || (current.searchParams.get('tab') ?? 'overview') === tab)) {
    return url;
  }

  const params = url.searchParams;
  for (const key of ['projectId', 'tab', 'task', 'taskId', 'manage', ...checkoutParams]) {
    params.delete(key);
  }
  params.set('view', view);
  if (view === 'project-detail' && projectId) {
    params.set('projectId', projectId);
    if (tab && tab !== 'overview') params.set('tab', tab);
  }
  return url;
}

export function workspaceTaskUrl(url: URL, taskId: string | null) {
  url.searchParams.delete('taskId');
  if (taskId) url.searchParams.set('task', taskId);
  else url.searchParams.delete('task');
  return url;
}

export function clearWorkspaceCheckout(url: URL, sessionId: string) {
  if (url.searchParams.get('session_id') === sessionId) {
    for (const key of checkoutParams) url.searchParams.delete(key);
  }
  return url;
}

export function updateWorkspaceUrl(url: URL, method: 'pushState' | 'replaceState' = 'pushState') {
  if (url.href !== window.location.href) {
    window.history[method](null, '', url.pathname + url.search + url.hash);
  }
}

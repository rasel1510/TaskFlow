'use client';

import { useCallback } from 'react';
import { useSearchParams } from 'next/navigation';
import { updateWorkspaceUrl } from './workspaceNavigation';

export function useWorkspaceTab<T extends string>(tabs: readonly T[], defaultTab: T) {
  const requestedTab = useSearchParams().get('tab');
  const tab = tabs.find(value => value === requestedTab) ?? defaultTab;

  const setTab = useCallback((nextTab: T) => {
    const url = new URL(window.location.href);
    if ((url.searchParams.get('tab') ?? defaultTab) === nextTab) return;

    if (nextTab === defaultTab) url.searchParams.delete('tab');
    else url.searchParams.set('tab', nextTab);
    updateWorkspaceUrl(url);
  }, [defaultTab]);

  return [tab, setTab] as const;
}

import { useSyncExternalStore } from 'react';

import type { VibeFilter } from '@/domain/rank';
import { defaultWeek } from '@/domain/weeks';

// The week and vibe chosen on the Weeks screen, kept while the app is open so
// coming back from a destination lands on the same list.

interface Selection {
  week: string;
  vibe: VibeFilter;
}

let current: Selection = { week: defaultWeek(new Date().toISOString().slice(0, 10)), vibe: 'all' };
const listeners = new Set<() => void>();

export const selection = {
  get: () => current,
  set(next: Partial<Selection>) {
    current = { ...current, ...next };
    for (const l of listeners) l();
  },
  subscribe(l: () => void) {
    listeners.add(l);
    return () => listeners.delete(l);
  },
};

export function useSelection(): Selection {
  return useSyncExternalStore(selection.subscribe, selection.get, selection.get);
}

import { useSyncExternalStore } from 'react';

import type { VibeFilter } from '@/domain/rank';
import { addDays, CAL_FIRST, CAL_LAST, defaultWeek } from '@/domain/weeks';

// The dates and vibe chosen on the map, kept while the app is open.

export interface Selection {
  start: string;
  end: string;
  vibe: VibeFilter;
}

function initial(): Selection {
  const start = defaultWeek(new Date().toISOString().slice(0, 10));
  return { start, end: addDays(start, 6), vibe: 'all' };
}

let current: Selection = initial();
const listeners = new Set<() => void>();

export const selection = {
  get: () => current,
  set(next: Partial<Selection>) {
    const merged = { ...current, ...next };
    // Keep the range inside the calendar and the right way round.
    if (merged.start < CAL_FIRST) merged.start = CAL_FIRST;
    if (merged.end > CAL_LAST) merged.end = CAL_LAST;
    if (merged.end < merged.start) merged.end = merged.start;
    current = merged;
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

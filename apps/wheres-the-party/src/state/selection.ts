import { useSyncExternalStore } from 'react';

import type { Setting } from '@/domain/types';
import { addDays, CAL_FIRST, CAL_LAST, defaultWeek } from '@/domain/weeks';

/** All places, or one kind: beaches, cities, lakes, desert. */
export type KindFilter = Setting | 'all';

// The dates and kind of place chosen on Explore, kept while the app is open.

export interface Selection {
  start: string;
  end: string;
  kind: KindFilter;
}

/** Before it comes round, the app opens on the busiest spring break week. */
export const SPRING_BREAK_PEAK = '2027-03-13';

function initial(): Selection {
  const today = new Date().toISOString().slice(0, 10);
  const start = today < SPRING_BREAK_PEAK ? SPRING_BREAK_PEAK : defaultWeek(today);
  return { start, end: addDays(start, 6), kind: 'all' };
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

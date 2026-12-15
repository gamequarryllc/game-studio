import destinationsJson from '@/data/destinations.json';
import periodsJson from '@/data/periods.json';
import sourcesJson from '@/data/sources.json';

import type { Destination, Period, Source } from './types';

// The curated calendar that ships inside the app. Later it will also be
// fetched from the studio site so it can be corrected without an app update.

export const DESTINATIONS = destinationsJson as Destination[];
export const PERIODS = periodsJson as Period[];
export const SOURCES = sourcesJson as Source[];

const destById = new Map(DESTINATIONS.map((d) => [d.id, d]));
const sourceById = new Map(SOURCES.map((s) => [s.id, s]));

export function destination(id: string): Destination | undefined {
  return destById.get(id);
}

export function source(id: string): Source | undefined {
  return sourceById.get(id);
}

export function periodsFor(destinationId: string): Period[] {
  return PERIODS.filter((p) => p.destinationId === destinationId).sort((a, b) => a.start.localeCompare(b.start));
}

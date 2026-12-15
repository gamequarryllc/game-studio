import type { Destination, Period, Vibe } from './types';
import { overlapDays, weekEnd } from './weeks';

// Ranks destinations for one week from the curated periods. Every rank can be
// explained: a card shows the periods that produced it, strongest first.
//
// - An event or holiday that touches the week counts in full (a festival
//   weekend makes the whole trip); a season counts by how much of the week it covers.
// - A pattern from past years counts a little less than a confirmed date.
// - The strongest reason sets the score; each extra reason adds a quarter of its own.

export type VibeFilter = Vibe | 'all';

export type Tier = 'packed' | 'busy' | 'buzz';

export interface Reason {
  period: Period;
  weight: number;
}

export interface Ranked {
  destination: Destination;
  score: number;
  tier: Tier;
  reasons: Reason[];
}

export const TIER_LABEL: Record<Tier, string> = { packed: 'Packed', busy: 'Busy', buzz: 'Some buzz' };

const USUAL_FACTOR = 0.9;
const EXTRA_FACTOR = 0.25;

export function tierFor(score: number): Tier {
  if (score >= 4.5) return 'packed';
  if (score >= 2.7) return 'busy';
  return 'buzz';
}

/** How much one period counts toward the trip from start to end (inclusive). */
export function periodWeight(period: Period, start: string, end: string = weekEnd(start)): number {
  const days = overlapDays(period.start, period.end, start, end);
  if (days === 0) return 0;
  const span = overlapDays(start, end, start, end);
  const cover = period.kind === 'season' ? Math.min(1, days / Math.min(span, 7)) : 1;
  const sure = period.certainty === 'confirmed' ? 1 : USUAL_FACTOR;
  return period.intensity * cover * sure;
}

export function rankWeek(destinations: Destination[], periods: Period[], weekStart: string, vibe: VibeFilter = 'all'): Ranked[] {
  return rankRange(destinations, periods, weekStart, weekEnd(weekStart), vibe);
}

/** Ranks destinations for a trip from start to end (inclusive ISO dates). */
export function rankRange(destinations: Destination[], periods: Period[], start: string, end: string, vibe: VibeFilter = 'all'): Ranked[] {
  const byDest = new Map<string, Reason[]>();
  for (const period of periods) {
    if (vibe !== 'all' && !period.vibes.includes(vibe)) continue;
    const weight = periodWeight(period, start, end);
    if (weight <= 0) continue;
    const list = byDest.get(period.destinationId) ?? [];
    list.push({ period, weight });
    byDest.set(period.destinationId, list);
  }
  const out: Ranked[] = [];
  for (const destination of destinations) {
    const reasons = byDest.get(destination.id);
    if (!reasons) continue;
    reasons.sort((a, b) => b.weight - a.weight || a.period.name.localeCompare(b.period.name));
    const [top, ...rest] = reasons;
    const score = top.weight + rest.reduce((sum, r) => sum + r.weight * EXTRA_FACTOR, 0);
    out.push({ destination, score, tier: tierFor(score), reasons });
  }
  out.sort((a, b) => b.score - a.score || a.destination.name.localeCompare(b.destination.name));
  return out;
}

/** How lively one day is across the country: the sum of the top five places' scores. */
export function dayHeat(destinations: Destination[], periods: Period[], day: string): number {
  return rankRange(destinations, periods, day, day)
    .slice(0, 5)
    .reduce((sum, r) => sum + r.score, 0);
}

/** Every day's heat from first to last, scaled 0..1 against the busiest day. */
export function heatByDay(destinations: Destination[], periods: Period[], days: string[]): Map<string, number> {
  const raw = days.map((d) => dayHeat(destinations, periods, d));
  const max = Math.max(...raw, 1);
  return new Map(days.map((d, i) => [d, raw[i] / max]));
}

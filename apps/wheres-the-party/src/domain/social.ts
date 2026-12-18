import type { Summary } from '@/community';

import { encode } from './geohash';
import type { Destination } from './types';

// What other people are saying about a place for a week, and the sample
// crowd the app can show before there is a real one.
//
// Cold start: the curated calendar makes the app useful with nobody else on
// it, so community numbers stay out of sight until a place-week has
// SHOW_FROM people on it, and below that the app asks you to be one of the
// first. Each place fills in on its own; nothing waits for everyone at once.

export const SHOW_FROM = 10;

export function total(s: Summary | null | undefined): number {
  return s ? s.counts.interested + s.counts.planning + s.counts.going : 0;
}

/** The short line on a listing, or nothing while too few people have answered. */
export function crowdLine(s: Summary | null | undefined): string | null {
  if (total(s) < SHOW_FROM) return null;
  const { going, planning, interested } = s!.counts;
  if (going >= 5) return `${going.toLocaleString('en-US')} going`;
  return `${(going + planning + interested).toLocaleString('en-US')} thinking about it`;
}

/** The fuller line on a place page. */
export function crowdDetail(s: Summary | null | undefined): string {
  if (total(s) < SHOW_FROM) return 'Be one of the first to say you’re going. Counts show up once 10 people do.';
  const { going, planning, interested } = s!.counts;
  const n = (x: number) => x.toLocaleString('en-US');
  return `${n(going)} going, ${n(planning)} planning, ${n(interested)} interested`;
}

function hash(s: string): number {
  let h = 2166136261;
  for (let i = 0; i < s.length; i++) {
    h ^= s.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return h >>> 0;
}

function seeded(seed: number) {
  let a = seed;
  return () => {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/**
 * A made-up crowd for one place-week, sized by how busy the calendar says it
 * is (score 0 to about 6), so the preview looks like a launched app. Only
 * shown when the sample switch in About is on.
 */
export function sampleSummary(d: Destination, weekStart: string, score: number): Summary {
  const r = seeded(hash(`${d.id}|${weekStart}`));
  const scale = Math.max(0, score) ** 2.2 * (6 + r() * 6);
  const going = Math.round(scale * (0.5 + r() * 0.3));
  const planning = Math.round(scale * (0.7 + r() * 0.4));
  const interested = Math.round(scale * (1.4 + r() * 1.2));
  const cells: Record<string, number> = {};
  const spots = d.areas.length > 0 ? d.areas : [{ lat: d.lat, lng: d.lng, radius: 1500, name: '' }];
  const pins = Math.min(400, going + planning);
  for (let i = 0; i < pins; i++) {
    const a = spots[Math.floor(r() * spots.length)];
    // Most people bunch in the busy areas; a few spread out.
    const spread = (a.radius / 111000) * (r() < 0.8 ? 1 : 3);
    const cell = encode(a.lat + (r() - 0.5) * 2 * spread, a.lng + (r() - 0.5) * 2 * spread);
    cells[cell] = (cells[cell] ?? 0) + 1;
  }
  return { counts: { going, planning, interested }, cells, medianNights: 3 + Math.floor(r() * 3) };
}

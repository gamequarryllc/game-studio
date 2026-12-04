import { CATEGORY_INFO } from './categories';
import { distanceKm, inRegion } from './geo';
import { inWindow, type TimeWindow } from './time';
import type { Category, Event, Region } from './types';

// Putting the sources together: dropping the same event listed twice,
// filtering by time, kind and place, and grouping pins that sit on top of
// each other.

const STOP = new Set(['the', 'a', 'an', 'and', 'at', 'of', 'with', 'in', 'on', 'for', 'live', 'night', 'presents']);

function words(title: string): Set<string> {
  return new Set(
    title
      .toLowerCase()
      .normalize('NFKD')
      .replace(/[^a-z0-9 ]+/g, ' ')
      .split(/\s+/)
      .filter((w) => w.length > 1 && !STOP.has(w)),
  );
}

export function titleSimilarity(a: string, b: string): number {
  const A = words(a);
  const B = words(b);
  if (!A.size || !B.size) return a.trim().toLowerCase() === b.trim().toLowerCase() ? 1 : 0;
  let common = 0;
  for (const w of A) if (B.has(w)) common++;
  return common / Math.min(A.size, B.size);
}

/** Two listings of the same thing: same-ish name, starting within 45 minutes, within 300 m. */
export function sameEvent(a: Event, b: Event): boolean {
  if (Math.abs(a.start - b.start) > 45 * 60_000) return false;
  if (distanceKm(a, b) > 0.3) return false;
  return titleSimilarity(a.title, b.title) >= 0.6;
}

/** How much a listing tells you, to keep the better of two duplicates. */
function richness(e: Event): number {
  return (e.description?.length ? 2 : 0) + (e.price ? 1 : 0) + (e.url ? 1 : 0) + (e.venue ? 1 : 0) + (e.end ? 1 : 0) + (e.source === 'calendar' ? 0.5 : 0);
}

export function dedupe(events: Event[]): Event[] {
  const sorted = [...events].sort((a, b) => a.start - b.start);
  const kept: Event[] = [];
  const seenIds = new Set<string>();
  for (const e of sorted) {
    if (seenIds.has(e.id)) continue;
    seenIds.add(e.id);
    // Only listings that start within 45 minutes can match, and the list is in start order.
    let dup = -1;
    for (let i = kept.length - 1; i >= 0 && e.start - kept[i].start <= 45 * 60_000; i--) {
      if (sameEvent(kept[i], e)) {
        dup = i;
        break;
      }
    }
    if (dup < 0) kept.push(e);
    else if (richness(e) > richness(kept[dup])) kept[dup] = { ...e, description: e.description || kept[dup].description, price: e.price || kept[dup].price, url: e.url || kept[dup].url };
  }
  return kept;
}

export interface Filter {
  window: TimeWindow;
  /** Empty means every kind. */
  categories: Category[];
  freeOnly?: boolean;
}

export function applyFilter(events: Event[], f: Filter): Event[] {
  const cats = new Set(f.categories);
  return events.filter((e) => inWindow(e, f.window) && (cats.size === 0 || cats.has(e.category)) && (!f.freeOnly || e.price === 'Free'));
}

/** In the view, soonest first; a tie goes to the nearer one. */
export function inView(events: Event[], region: Region): Event[] {
  const centre = { lat: region.lat, lng: region.lng };
  return events.filter((e) => inRegion(e, region)).sort((a, b) => a.start - b.start || distanceKm(a, centre) - distanceKm(b, centre));
}

export function countByCategory(events: Event[]): Partial<Record<Category, number>> {
  const out: Partial<Record<Category, number>> = {};
  for (const e of events) out[e.category] = (out[e.category] ?? 0) + 1;
  return out;
}

export interface PinSpot {
  /** An event id, or "group:…" for several. */
  id: string;
  lat: number;
  lng: number;
  events: Event[];
  /** The kind shared by every event here, or null when they differ. */
  category: Category | null;
}

/**
 * Groups events whose pins would overlap at this view. The view is cut into a
 * grid about 7 cells across; events in one cell become one pin with a count.
 * Events at the very same spot (one venue, several nights) always share a pin.
 */
export function groupPins(events: Event[], region: Region, cellsAcross = 7): PinSpot[] {
  const cell = region.lngDelta / cellsAcross;
  const buckets = new Map<string, Event[]>();
  for (const e of events) {
    const key = cell > 0.004 ? `${Math.floor(e.lat / cell)}:${Math.floor(e.lng / cell)}` : `${e.lat.toFixed(4)}:${e.lng.toFixed(4)}`;
    const list = buckets.get(key);
    if (list) list.push(e);
    else buckets.set(key, [e]);
  }
  const spots: PinSpot[] = [];
  for (const [key, list] of buckets) {
    if (list.length === 1) {
      const e = list[0];
      spots.push({ id: e.id, lat: e.lat, lng: e.lng, events: list, category: e.category });
      continue;
    }
    const lat = list.reduce((s, e) => s + e.lat, 0) / list.length;
    const lng = list.reduce((s, e) => s + e.lng, 0) / list.length;
    const cats = new Set(list.map((e) => e.category));
    spots.push({ id: `group:${key}`, lat, lng, events: list.sort((a, b) => a.start - b.start), category: cats.size === 1 ? list[0].category : null });
  }
  return spots;
}

/** True when every event in a group is at one spot, so zooming in will not split it. */
export function oneSpot(spot: PinSpot): boolean {
  return spot.events.every((e) => distanceKm(e, spot.events[0]) < 0.03);
}

export function categoryLabel(c: Category): string {
  return CATEGORY_INFO[c].label;
}

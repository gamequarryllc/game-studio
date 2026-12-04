import { isCategory } from './categories';
import type { Camera, Doc, Event, Feed, NavApp, Settings } from './types';

// The one document the app keeps on the phone: settings, the person's
// calendar links, saved events, and places already looked up.

export const DEFAULT_SETTINGS: Settings = {
  onboarded: false,
  ticketmasterKey: '',
  useTicketmaster: true,
  useCityFeeds: true,
  navApp: 'ask',
  sample: false,
};

export function emptyDoc(): Doc {
  return { version: 1, settings: { ...DEFAULT_SETTINGS }, feeds: [], saved: [], geocache: {} };
}

const NAV: NavApp[] = ['ask', 'apple', 'google', 'waze'];
const MAX_GEOCACHE = 2000;

function asEvent(x: unknown): Event | null {
  if (!x || typeof x !== 'object') return null;
  const e = x as Record<string, unknown>;
  if (typeof e.id !== 'string' || typeof e.title !== 'string' || typeof e.start !== 'number' || typeof e.lat !== 'number' || typeof e.lng !== 'number') return null;
  if (!isCategory(e.category)) return null;
  return e as unknown as Event;
}

function asFeed(x: unknown): Feed | null {
  if (!x || typeof x !== 'object') return null;
  const f = x as Record<string, unknown>;
  if (typeof f.id !== 'string' || typeof f.url !== 'string') return null;
  return {
    id: f.id,
    url: f.url,
    name: typeof f.name === 'string' && f.name ? f.name : 'Calendar',
    kind: f.kind === 'wordpress' ? 'wordpress' : 'calendar',
    addedAt: typeof f.addedAt === 'number' ? f.addedAt : 0,
    lastOkAt: typeof f.lastOkAt === 'number' ? f.lastOkAt : undefined,
    lastCount: typeof f.lastCount === 'number' ? f.lastCount : undefined,
    lastError: typeof f.lastError === 'string' ? f.lastError : undefined,
  };
}

/** Reads a saved document, keeping whatever is good in it. Throws only when it is not JSON at all. */
export function parseDocText(text: string): Doc {
  const raw = JSON.parse(text) as Record<string, unknown>;
  const doc = emptyDoc();
  if (!raw || typeof raw !== 'object') return doc;
  const s = (raw.settings ?? {}) as Record<string, unknown>;
  doc.settings = {
    onboarded: s.onboarded === true,
    ticketmasterKey: typeof s.ticketmasterKey === 'string' ? s.ticketmasterKey.trim() : '',
    useTicketmaster: s.useTicketmaster !== false,
    useCityFeeds: s.useCityFeeds !== false,
    navApp: NAV.includes(s.navApp as NavApp) ? (s.navApp as NavApp) : 'ask',
    sample: s.sample === true,
  };
  doc.feeds = Array.isArray(raw.feeds) ? raw.feeds.map(asFeed).filter((f): f is Feed => f !== null) : [];
  doc.saved = Array.isArray(raw.saved) ? raw.saved.map(asEvent).filter((e): e is Event => e !== null) : [];
  if (raw.geocache && typeof raw.geocache === 'object') {
    for (const [k, v] of Object.entries(raw.geocache as Record<string, unknown>)) {
      if (v === null) doc.geocache[k] = null;
      else if (v && typeof v === 'object' && typeof (v as { lat: unknown }).lat === 'number' && typeof (v as { lng: unknown }).lng === 'number') doc.geocache[k] = { lat: (v as { lat: number }).lat, lng: (v as { lng: number }).lng };
    }
  }
  const cam = raw.lastCamera as Camera | undefined;
  if (cam && [cam.lat, cam.lng, cam.zoom].every((n) => typeof n === 'number' && Number.isFinite(n))) doc.lastCamera = { lat: cam.lat, lng: cam.lng, zoom: cam.zoom };
  return doc;
}

export function serializeDoc(doc: Doc): string {
  return JSON.stringify(doc);
}

// ---------- Changes ----------

export function setSettings(doc: Doc, patch: Partial<Settings>): Doc {
  return { ...doc, settings: { ...doc.settings, ...patch } };
}

export function isSaved(doc: Doc, id: string): boolean {
  return doc.saved.some((e) => e.id === id);
}

export function toggleSaved(doc: Doc, event: Event): Doc {
  return isSaved(doc, event.id) ? { ...doc, saved: doc.saved.filter((e) => e.id !== event.id) } : { ...doc, saved: [...doc.saved, event] };
}

/** Saved events that finished more than a day ago are dropped. */
export function pruneSaved(doc: Doc, now: number): Doc {
  const keep = doc.saved.filter((e) => (e.end ?? e.start + 2 * 3_600_000) > now - 24 * 3_600_000);
  return keep.length === doc.saved.length ? doc : { ...doc, saved: keep };
}

export function addFeed(doc: Doc, feed: Feed): Doc {
  if (doc.feeds.some((f) => f.url === feed.url)) return doc;
  return { ...doc, feeds: [...doc.feeds, feed] };
}

export function updateFeed(doc: Doc, id: string, patch: Partial<Feed>): Doc {
  return { ...doc, feeds: doc.feeds.map((f) => (f.id === id ? { ...f, ...patch } : f)) };
}

export function removeFeed(doc: Doc, id: string): Doc {
  return { ...doc, feeds: doc.feeds.filter((f) => f.id !== id) };
}

export function cachePlaces(doc: Doc, found: Record<string, { lat: number; lng: number } | null>): Doc {
  const keys = Object.keys(found);
  if (!keys.length) return doc;
  const merged = { ...doc.geocache, ...found };
  const all = Object.keys(merged);
  // Oldest entries go first once the cache is full (objects keep insertion order).
  if (all.length > MAX_GEOCACHE) for (const k of all.slice(0, all.length - MAX_GEOCACHE)) delete merged[k];
  return { ...doc, geocache: merged };
}

export function placeKey(location: string): string {
  return location.trim().toLowerCase().replace(/\s+/g, ' ');
}

import { calendarName, parseIcs } from '@/domain/ics';
import { distanceKm, MAX_SEARCH_RADIUS_KM, regionRadiusKm } from '@/domain/geo';
import { feedTarget, fromCityFile, fromIcs, fromTicketmaster, fromTribe, type TmEvent, type TribeEvent } from '@/domain/normalize';
import { placeKey } from '@/domain/doc';
import type { Event, Feed, Region } from '@/domain/types';

import { getText, SourceError, type Fetcher } from './http';

// Where events come from. Each loader takes the area and the dates, and gives
// back events or a plain-language reason it could not.

export interface Span {
  from: number;
  to: number;
}

const iso = (ms: number) => new Date(ms).toISOString().replace(/\.\d{3}Z$/, 'Z');

// ---------- Ticketmaster ----------

export async function loadTicketmaster(fetcher: Fetcher, key: string, region: Region, span: Span): Promise<Event[]> {
  const radius = Math.min(MAX_SEARCH_RADIUS_KM, Math.ceil(regionRadiusKm(region)));
  const out: Event[] = [];
  // Up to three pages of 200, soonest first: plenty for one area and one week.
  for (let page = 0; page < 3; page++) {
    const url =
      `https://app.ticketmaster.com/discovery/v2/events.json?apikey=${encodeURIComponent(key)}` +
      `&latlong=${region.lat.toFixed(4)},${region.lng.toFixed(4)}&radius=${radius}&unit=km` +
      `&startDateTime=${iso(span.from)}&endDateTime=${iso(span.to)}&size=200&page=${page}&sort=date,asc`;
    let body: { _embedded?: { events?: TmEvent[] }; page?: { totalPages?: number } };
    try {
      body = JSON.parse(await getText(fetcher, url));
    } catch (e) {
      if (e instanceof SourceError && (e.status === 401 || e.status === 403)) throw new SourceError('Ticketmaster did not accept the key. Check it in Settings.');
      if (e instanceof SourceError) throw e;
      throw new SourceError('Ticketmaster sent something unreadable.');
    }
    for (const raw of body._embedded?.events ?? []) {
      const ev = fromTicketmaster(raw);
      if (ev) out.push(ev);
    }
    if ((body.page?.totalPages ?? 1) <= page + 1) break;
  }
  return out;
}

// ---------- Calendar links ----------

export type Geocoder = (text: string) => Promise<{ lat: number; lng: number } | null>;

export interface FeedResult {
  events: Event[];
  /** The calendar's own name, when it has one. */
  name?: string;
  /** Places looked up this time, to remember. */
  found: Record<string, { lat: number; lng: number } | null>;
}

const MAX_LOOKUPS = 25;

/**
 * Places from LOCATION lines and venue addresses, looked up once and then
 * remembered. At most 25 new lookups per load, nearest-in-time first, so a
 * big calendar fills in over a few refreshes instead of hammering the geocoder.
 */
async function place(text: string, cache: Record<string, { lat: number; lng: number } | null>, found: FeedResult['found'], geocode: Geocoder, budget: { left: number }) {
  const key = placeKey(text);
  if (!key) return null;
  if (key in cache) return cache[key];
  if (key in found) return found[key];
  if (budget.left <= 0) return undefined;
  budget.left--;
  const hit = await geocode(text).catch(() => null);
  found[key] = hit;
  return hit;
}

async function loadCalendar(fetcher: Fetcher, feed: Feed, url: string, span: Span, cache: Record<string, { lat: number; lng: number } | null>, geocode: Geocoder): Promise<FeedResult> {
  const text = await getText(fetcher, url, 20_000);
  if (!/BEGIN:VCALENDAR/i.test(text.slice(0, 2000))) throw new SourceError('That address is not a calendar file.');
  const items = parseIcs(text, span.from, span.to);
  const found: FeedResult['found'] = {};
  const budget = { left: MAX_LOOKUPS };
  const events: Event[] = [];
  for (const item of items) {
    const where = item.geo ? null : item.location ? await place(item.location, cache, found, geocode, budget) : null;
    const ev = fromIcs(item, feed, where ?? null);
    if (ev) events.push(ev);
  }
  return { events, name: calendarName(text) || undefined, found };
}

async function loadWordpress(fetcher: Fetcher, feed: Feed, base: string, span: Span, cache: Record<string, { lat: number; lng: number } | null>, geocode: Geocoder): Promise<FeedResult> {
  const local = (ms: number) => {
    const d = new Date(ms);
    const p = (n: number) => String(n).padStart(2, '0');
    return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())} 00:00:00`;
  };
  const found: FeedResult['found'] = {};
  const budget = { left: MAX_LOOKUPS };
  const events: Event[] = [];
  let siteName: string | undefined;
  for (let page = 1; page <= 4; page++) {
    const url = `${base}?start_date=${encodeURIComponent(local(span.from))}&end_date=${encodeURIComponent(local(span.to + 86_400_000))}&per_page=50&page=${page}`;
    const text = await getText(fetcher, url, 20_000);
    let body: { events?: TribeEvent[]; total_pages?: number };
    try {
      body = JSON.parse(text);
    } catch {
      throw new SourceError('That site does not have an events calendar the app can read.');
    }
    if (!Array.isArray(body.events)) throw new SourceError('That site does not have an events calendar the app can read.');
    if (!siteName) siteName = new URL(base).hostname.replace(/^www\./, '');
    for (const raw of body.events) {
      const ev = fromTribe(raw, { id: feed.id, name: feed.name });
      if (!ev) continue;
      if (!Number.isFinite(ev.lat) || !Number.isFinite(ev.lng)) {
        const p = ev.address ? await place([ev.venue, ev.address].filter(Boolean).join(', '), cache, found, geocode, budget) : null;
        if (!p) continue;
        ev.lat = p.lat;
        ev.lng = p.lng;
      }
      if ((ev.end ?? ev.start + 7_200_000) > span.from) events.push(ev);
    }
    if ((body.total_pages ?? 1) <= page) break;
  }
  return { events, name: siteName, found };
}

/**
 * Loads one of the person's links. A website is tried as a WordPress events
 * calendar first and then as the calendar file such sites also publish.
 */
export async function loadFeed(fetcher: Fetcher, feed: Feed, span: Span, cache: Record<string, { lat: number; lng: number } | null>, geocode: Geocoder): Promise<FeedResult> {
  const target = feedTarget(feed.url);
  if (!target) throw new SourceError('That is not a web address.');
  if (target.kind === 'calendar') return loadCalendar(fetcher, feed, target.url, span, cache, geocode);
  try {
    return await loadWordpress(fetcher, feed, target.url, span, cache, geocode);
  } catch (first) {
    const site = target.url.replace(/\/wp-json\/tribe\/events\/v1\/events$/, '');
    for (const guess of [feed.url.trim(), `${site}/events/?ical=1`]) {
      try {
        const res = await loadCalendar(fetcher, feed, /^https?:/i.test(guess) ? guess : `https://${guess}`, span, cache, geocode);
        return res;
      } catch {
        // try the next guess
      }
    }
    throw first;
  }
}

// ---------- The studio's nightly city files ----------

export const CITY_FEED_BASE = 'https://raw.githubusercontent.com/gamequarryllc/game-studio/plaintown-feeds';

export interface CityEntry {
  id: string;
  name: string;
  lat: number;
  lng: number;
  radiusKm: number;
}

export async function loadCityIndex(fetcher: Fetcher): Promise<CityEntry[]> {
  const text = await getText(fetcher, `${CITY_FEED_BASE}/index.json`);
  const body = JSON.parse(text) as { cities?: CityEntry[] };
  return (body.cities ?? []).filter((c) => typeof c.id === 'string' && /^[a-z0-9-]+$/.test(c.id) && Number.isFinite(c.lat) && Number.isFinite(c.lng));
}

/** The cities whose circle touches the area in view. */
export function citiesFor(index: CityEntry[], region: Region): CityEntry[] {
  const r = regionRadiusKm(region);
  return index.filter((c) => distanceKm(c, region) <= r + c.radiusKm);
}

export async function loadCity(fetcher: Fetcher, city: CityEntry, span: Span): Promise<Event[]> {
  const text = await getText(fetcher, `${CITY_FEED_BASE}/cities/${city.id}.json`);
  const body = JSON.parse(text) as { events?: unknown[] };
  return (body.events ?? []).map(fromCityFile).filter((e): e is Event => e !== null && e.start < span.to && (e.end ?? e.start + 7_200_000) > span.from);
}

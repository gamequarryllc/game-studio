// The nightly city feeds. For each city in sources.json, reads its public
// calendars, turns them into the app's events (the same code the app uses),
// finds a place for any event that gives only an address, drops duplicates,
// and writes one file per city plus an index:
//
//   <out>/index.json          { updated, cities: [{ id, name, lat, lng, radiusKm, count, sources }] }
//   <out>/cities/<id>.json    { updated, events: [...] }
//   <out>/geocache.json       addresses already looked up (kept between runs)
//
//   npx tsx apps/plaintown/feeds/build.ts --out <dir>
//
// Runs on GitHub Actions (.github/workflows/plaintown-feeds.yml), which
// pushes <dir> to the plaintown-feeds branch. The app reads the files from
// raw.githubusercontent.com. No server, nothing to pay for.

import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

import { isCategory } from '../src/domain/categories';
import { distanceKm } from '../src/domain/geo';
import { parseIcs } from '../src/domain/ics';
import { dedupe } from '../src/domain/merge';
import { feedTarget, fromIcs, fromTribe, type TribeEvent } from '../src/domain/normalize';
import type { Category, Event } from '../src/domain/types';

interface Source {
  name: string;
  type: 'ics' | 'wordpress';
  url: string;
  query?: string;
  category?: Category;
}

interface City {
  id: string;
  name: string;
  lat: number;
  lng: number;
  radiusKm: number;
  tz: string;
  sources: Source[];
}

const here = dirname(fileURLToPath(import.meta.url));
const outAt = process.argv.indexOf('--out');
const OUT = outAt > 0 ? process.argv[outAt + 1] : join(here, 'out');
const UA = 'Plaintown city feeds (github.com/gamequarryllc/game-studio)';
const DAYS = 10;

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

async function get(url: string, accept: string): Promise<string> {
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), 30_000);
  try {
    const res = await fetch(url, { headers: { 'User-Agent': UA, Accept: accept }, signal: ctrl.signal, redirect: 'follow' });
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    return await res.text();
  } finally {
    clearTimeout(timer);
  }
}

// ---------- Places ----------

type Point = { lat: number; lng: number } | null;
const cachePath = join(OUT, 'geocache.json');
const geocache: Record<string, Point> = existsSync(cachePath) ? JSON.parse(readFileSync(cachePath, 'utf8')) : {};
let lookups = 0;
const MAX_LOOKUPS = 150;

/** OpenStreetMap's Nominatim, at most one request a second as its usage policy asks, every answer kept. */
async function geocode(text: string, city: City): Promise<Point> {
  const key = text.trim().toLowerCase().replace(/\s+/g, ' ');
  if (!key) return null;
  if (key in geocache) return geocache[key];
  if (lookups >= MAX_LOOKUPS) return null;
  lookups++;
  await sleep(1100);
  const d = 0.6;
  const url =
    `https://nominatim.openstreetmap.org/search?format=json&limit=1&countrycodes=us&q=${encodeURIComponent(text)}` +
    `&viewbox=${city.lng - d},${city.lat + d},${city.lng + d},${city.lat - d}&bounded=0`;
  try {
    const hits = JSON.parse(await get(url, 'application/json')) as { lat: string; lon: string }[];
    const p = hits[0] ? { lat: Number(hits[0].lat), lng: Number(hits[0].lon) } : null;
    geocache[key] = p && Number.isFinite(p.lat) && Number.isFinite(p.lng) ? p : null;
  } catch {
    return null; // not cached: try again next run
  }
  return geocache[key];
}

// ---------- Sources ----------

async function readIcs(src: Source, city: City, from: number, to: number): Promise<Event[]> {
  const target = feedTarget(src.url);
  const text = await get(target?.url ?? src.url, 'text/calendar, text/plain, */*');
  if (!/BEGIN:VCALENDAR/i.test(text.slice(0, 2000))) throw new Error('not a calendar file');
  const out: Event[] = [];
  const items = parseIcs(text, from, to);
  let noPlace = 0;
  for (const item of items) {
    const where = item.geo ? null : item.location ? await geocode(item.location, city) : null;
    const ev = fromIcs(item, { id: slug(src.name), name: src.name }, where);
    if (ev) out.push(ev);
    else noPlace++;
  }
  const total = (text.match(/BEGIN:VEVENT/gi) ?? []).length;
  console.log(`  ${src.name}: ${total} events in the file, ${items.length} in the next ${DAYS} days, ${noPlace} with no place found`);
  return out;
}

async function readWordpress(src: Source, city: City, from: number, to: number): Promise<Event[]> {
  const day = (ms: number) => new Date(ms).toISOString().slice(0, 10);
  const out: Event[] = [];
  for (let page = 1; page <= 5; page++) {
    const url = `${src.url}?start_date=${day(from)}&end_date=${day(to)}&per_page=50&page=${page}${src.query ? `&${src.query}` : ''}`;
    const body = JSON.parse(await get(url, 'application/json')) as { events?: TribeEvent[]; total_pages?: number };
    for (const raw of body.events ?? []) {
      const ev = fromTribe(raw, { id: slug(src.name), name: src.name });
      if (!ev) continue;
      if (!Number.isFinite(ev.lat) || !Number.isFinite(ev.lng)) {
        const p = ev.address ? await geocode([ev.venue, ev.address].filter(Boolean).join(', '), city) : null;
        if (!p) continue;
        ev.lat = p.lat;
        ev.lng = p.lng;
      }
      out.push(ev);
    }
    if ((body.total_pages ?? 1) <= page) break;
  }
  return out;
}

function slug(s: string): string {
  return s.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');
}

/** The kind from the source, when the event's own words only gave the catch-all. */
function withDefault(e: Event, src: Source): Event {
  if (src.category && isCategory(src.category) && e.category === 'social') return { ...e, category: src.category };
  return e;
}

// ---------- Run ----------

async function main() {
  const config = JSON.parse(readFileSync(join(here, 'sources.json'), 'utf8')) as { cities: City[] };
  mkdirSync(join(OUT, 'cities'), { recursive: true });
  const now = Date.now();
  const from = now - 6 * 3_600_000;
  const to = now + DAYS * 86_400_000;
  const index: unknown[] = [];

  for (const city of config.cities) {
    // Calendar times with no zone are the city's own wall-clock times.
    process.env.TZ = city.tz;
    const all: Event[] = [];
    const report: { name: string; ok: boolean; count: number; error?: string }[] = [];
    for (const src of city.sources) {
      try {
        const list = (src.type === 'wordpress' ? await readWordpress(src, city, from, to) : await readIcs(src, city, from, to))
          .map((e) => withDefault(e, src))
          // A group's calendar can list events far away (a trip, an online meeting with an address); keep the city's.
          .filter((e) => distanceKm(e, city) <= city.radiusKm * 1.5);
        all.push(...list);
        report.push({ name: src.name, ok: true, count: list.length });
        console.log(`${city.id}: ${src.name}: ${list.length} events`);
      } catch (e) {
        report.push({ name: src.name, ok: false, count: 0, error: String((e as Error).message ?? e).slice(0, 200) });
        console.log(`::warning title=${city.id}::${src.name} failed: ${String((e as Error).message ?? e)}`);
      }
    }
    const events = dedupe(all).map((e) => ({ ...e, id: e.id.replace(/^(cal|wp):/, ''), source: undefined }));
    writeFileSync(join(OUT, 'cities', `${city.id}.json`), JSON.stringify({ updated: now, events }));
    index.push({ id: city.id, name: city.name, lat: city.lat, lng: city.lng, radiusKm: city.radiusKm, count: events.length, sources: report });
    console.log(`${city.id}: ${events.length} events after merging`);
  }

  writeFileSync(join(OUT, 'index.json'), JSON.stringify({ updated: now, cities: index }, null, 1));
  writeFileSync(cachePath, JSON.stringify(geocache));
  console.log(`Looked up ${lookups} new places.`);
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});

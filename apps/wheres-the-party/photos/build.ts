// The photo job: finds real, freely licensed photos of each place with people
// having a good time, and writes photos.json for the app. Run weekly by
// .github/workflows/wtp-photos.yml, which publishes it to the
// wheres-the-party-photos branch; the app reads it from
// raw.githubusercontent.com and falls back to its drawn covers.
//
//   npx tsx apps/wheres-the-party/photos/build.ts --out <dir>
//
// Keys come from the environment (repository secrets), never from files:
//   PEXELS_API_KEY        https://www.pexels.com/api/
//   UNSPLASH_ACCESS_KEY   https://unsplash.com/developers
//   ANTHROPIC_API_KEY     optional: a quick look at each pick
//
// A photo is kept only when its own text (Unsplash location, description,
// Pexels alt text or page name) names the place, so a "Miami" photo really is
// Miami. With an Anthropic key, the best few are also looked at and kept only
// if they show that kind of place with people having fun. Places are
// refreshed one batch per run so the free API limits are never hit, and a
// place keeps its photos until better ones are found.

import fs from 'node:fs';
import path from 'node:path';

interface Destination {
  id: string;
  name: string;
  short?: string;
  state: string;
  setting: string;
}

export interface Photo {
  url: string;
  source: 'Unsplash' | 'Pexels';
  author: string;
  authorUrl: string;
  page: string;
  alt: string;
}

export interface Manifest {
  version: 1;
  updated: string;
  places: Record<string, { checked: string; photos: Photo[] }>;
}

interface Candidate extends Photo {
  text: string;
  score: number;
}

const HERE = path.dirname(new URL(import.meta.url).pathname);
const DESTS: Destination[] = JSON.parse(fs.readFileSync(path.join(HERE, '../src/data/destinations.json'), 'utf8'));
const OUT = process.argv[process.argv.indexOf('--out') + 1] ?? 'out';
const FILE = path.join(OUT, 'photos.json');
const PER_RUN = 12;
const KEEP = 3;
const STALE_DAYS = 28;

const PEXELS = process.env.PEXELS_API_KEY ?? '';
const UNSPLASH = process.env.UNSPLASH_ACCESS_KEY ?? '';
const ANTHROPIC = process.env.ANTHROPIC_API_KEY ?? '';

const LIVELY = ['people', 'friends', 'crowd', 'party', 'woman', 'women', 'girl', 'girls', 'man', 'men', 'group', 'couple', 'dancing', 'nightlife', 'bar', 'festival', 'fun', 'celebrat', 'swim', 'volleyball', 'sunbath', 'surf', 'boat'];
const WORDS: Record<string, string[]> = {
  beach: ['beach party', 'beach people', 'spring break'],
  city: ['nightlife', 'friends night out', 'street crowd'],
  lake: ['lake party', 'boat friends'],
  desert: ['pool party', 'friends'],
  forest: ['festival'],
};

function names(d: Destination): string[] {
  const base = d.name.replace(/ and .*$/, '').replace(/ City$/, '');
  return [...new Set([d.name, base, d.short ?? base].map((n) => n.toLowerCase()))];
}

function lively(text: string): number {
  const t = text.toLowerCase();
  return LIVELY.reduce((n, w) => n + (t.includes(w) ? 1 : 0), 0);
}

async function json(url: string, headers: Record<string, string>): Promise<any> {
  const res = await fetch(url, { headers });
  if (!res.ok) throw new Error(`${res.status} ${url.split('?')[0]}`);
  return res.json();
}

async function fromPexels(d: Destination, query: string): Promise<Candidate[]> {
  if (!PEXELS) return [];
  const q = encodeURIComponent(query);
  const data = await json(`https://api.pexels.com/v1/search?query=${q}&per_page=30&orientation=landscape`, { Authorization: PEXELS });
  return (data.photos ?? []).map((p: any) => {
    const text = `${p.alt ?? ''} ${decodeURIComponent(String(p.url ?? '')).replace(/[-/]/g, ' ')}`;
    return { url: p.src?.large2x ?? p.src?.large, source: 'Pexels', author: p.photographer, authorUrl: p.photographer_url, page: p.url, alt: p.alt ?? '', text, score: 0 };
  });
}

async function fromUnsplash(d: Destination, query: string): Promise<Candidate[]> {
  if (!UNSPLASH) return [];
  const q = encodeURIComponent(query);
  const data = await json(`https://api.unsplash.com/search/photos?query=${q}&per_page=30&orientation=landscape`, { Authorization: `Client-ID ${UNSPLASH}`, 'Accept-Version': 'v1' });
  return (data.results ?? []).map((p: any) => {
    const loc = p.location ? `${p.location.name ?? ''} ${p.location.city ?? ''}` : '';
    const tags = (p.tags ?? []).map((t: any) => t.title).join(' ');
    const text = `${p.description ?? ''} ${p.alt_description ?? ''} ${loc} ${tags}`;
    return {
      url: `${p.urls?.raw}&w=1400&q=80&fm=jpg&fit=crop`,
      source: 'Unsplash',
      author: p.user?.name ?? 'Unknown',
      authorUrl: `${p.user?.links?.html ?? 'https://unsplash.com'}?utm_source=wheres_the_party&utm_medium=referral`,
      page: `${p.links?.html ?? 'https://unsplash.com'}?utm_source=wheres_the_party&utm_medium=referral`,
      alt: p.alt_description ?? p.description ?? '',
      text,
      score: 0,
    };
  });
}

async function looksRight(d: Destination, c: Candidate): Promise<number> {
  if (!ANTHROPIC) return 5;
  const res = await fetch('https://api.anthropic.com/v1/messages', {
    method: 'POST',
    headers: { 'x-api-key': ANTHROPIC, 'anthropic-version': '2023-06-01', 'content-type': 'application/json' },
    body: JSON.stringify({
      model: 'claude-haiku-5-5',
      max_tokens: 60,
      messages: [
        {
          role: 'user',
          content: [
            { type: 'image', source: { type: 'url', url: c.url } },
            {
              type: 'text',
              text: `This photo is for a travel app's listing of ${d.name}, ${d.state} (a ${d.setting} vacation spot). Reply with only JSON: {"place": true|false, "fun": 0-10}. "place" is false if it clearly is not this kind of place or is unrelated (food close-up, text, a single object). "fun" is how much it shows people having a good time there (0 for no people). Nothing explicit or unsafe: if it is, place=false.`,
            },
          ],
        },
      ],
    }),
  });
  if (!res.ok) return 5;
  const data: any = await res.json();
  const m = String(data.content?.[0]?.text ?? '').match(/\{[^}]*\}/);
  if (!m) return 5;
  try {
    const v = JSON.parse(m[0]);
    return v.place ? Number(v.fun) || 0 : -1;
  } catch {
    return 5;
  }
}

async function photosFor(d: Destination): Promise<Photo[]> {
  const ns = names(d);
  const queries = (WORDS[d.setting] ?? ['people']).map((w) => `${d.name.replace(/ and .*$/, '')} ${w}`);
  const seen = new Set<string>();
  const all: Candidate[] = [];
  for (const q of queries) {
    for (const get of [fromUnsplash, fromPexels]) {
      try {
        for (const c of await get(d, q)) {
          if (!c.url || seen.has(c.page)) continue;
          seen.add(c.page);
          all.push(c);
        }
      } catch (e) {
        console.log(`  ${d.id}: ${(e as Error).message}`);
      }
    }
  }
  // Must name the place in its own text; then the livelier the better.
  const matched = all.filter((c) => ns.some((n) => c.text.toLowerCase().includes(n)));
  for (const c of matched) c.score = lively(c.text);
  matched.sort((a, b) => b.score - a.score);
  const picks: Candidate[] = [];
  for (const c of matched.slice(0, 8)) {
    const look = await looksRight(d, c);
    if (look < 0) continue;
    c.score += look;
    picks.push(c);
  }
  picks.sort((a, b) => b.score - a.score);
  return picks.slice(0, KEEP).map(({ text: _t, score: _s, ...p }) => p);
}

async function main() {
  if (!PEXELS && !UNSPLASH) {
    console.log('No PEXELS_API_KEY or UNSPLASH_ACCESS_KEY yet: nothing to do.');
    return;
  }
  fs.mkdirSync(OUT, { recursive: true });
  const old: Manifest = fs.existsSync(FILE) ? JSON.parse(fs.readFileSync(FILE, 'utf8')) : { version: 1, updated: '', places: {} };
  const today = new Date().toISOString().slice(0, 10);
  const cutoff = new Date(Date.now() - STALE_DAYS * 86400000).toISOString().slice(0, 10);
  // Places never checked first, then the longest ago.
  const due = DESTS.filter((d) => !old.places[d.id] || old.places[d.id].checked < cutoff || old.places[d.id].photos.length === 0)
    .sort((a, b) => (old.places[a.id]?.checked ?? '').localeCompare(old.places[b.id]?.checked ?? ''))
    .slice(0, PER_RUN);
  const places = { ...old.places };
  for (const d of due) {
    const photos = await photosFor(d);
    console.log(`${d.id}: ${photos.length} photo(s)`);
    // Keep last time's photos if nothing good turned up this time.
    places[d.id] = { checked: today, photos: photos.length > 0 ? photos : (old.places[d.id]?.photos ?? []) };
  }
  for (const id of Object.keys(places)) if (!DESTS.some((d) => d.id === id)) delete places[id];
  const next: Manifest = { version: 1, updated: today, places };
  fs.writeFileSync(FILE, `${JSON.stringify(next, null, 1)}\n`);
}

void main();

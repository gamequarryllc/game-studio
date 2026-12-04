import { classify, isCategory } from './categories';
import type { IcsEvent } from './ics';
import type { Category, Event, Feed } from './types';

// Turning each source's own shape into the app's Event.

export function cleanText(html: string | undefined | null): string {
  if (!html) return '';
  return html
    .replace(/<br\s*\/?>/gi, '\n')
    .replace(/<\/p>/gi, '\n\n')
    .replace(/<[^>]+>/g, '')
    .replace(/&nbsp;/g, ' ')
    .replace(/&amp;/g, '&')
    .replace(/&quot;/g, '"')
    .replace(/&#0?39;|&rsquo;|&lsquo;|&#8217;|&#8216;/g, '’')
    .replace(/&ldquo;|&rdquo;|&#8220;|&#8221;/g, '"')
    .replace(/&ndash;|&#8211;/g, '–')
    .replace(/&mdash;|&#8212;/g, '—')
    .replace(/&hellip;|&#8230;/g, '…')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&#(\d+);/g, (_, n: string) => String.fromCharCode(Number(n)))
    .replace(/[ \t]+/g, ' ')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
}

function money(min?: number, max?: number, currency = 'USD'): string {
  const sym = currency === 'USD' ? '$' : `${currency} `;
  const f = (n: number) => (Number.isInteger(n) ? String(n) : n.toFixed(2));
  if (min === undefined && max === undefined) return '';
  if (!min && !max) return 'Free';
  if (min !== undefined && max !== undefined && Math.round(min) !== Math.round(max)) return `${sym}${f(min)} to ${sym}${f(max)}`;
  return `${sym}${f((min ?? max) as number)}`;
}

// ---------- Ticketmaster Discovery API ----------

interface TmVenue {
  name?: string;
  address?: { line1?: string };
  city?: { name?: string };
  state?: { stateCode?: string };
  location?: { latitude?: string; longitude?: string };
}

export interface TmEvent {
  id: string;
  name: string;
  url?: string;
  info?: string;
  pleaseNote?: string;
  dates?: { start?: { dateTime?: string; localDate?: string; dateTBA?: boolean; timeTBA?: boolean; noSpecificTime?: boolean }; end?: { dateTime?: string }; status?: { code?: string } };
  classifications?: { segment?: { name?: string }; genre?: { name?: string }; subGenre?: { name?: string }; family?: boolean }[];
  priceRanges?: { min?: number; max?: number; currency?: string }[];
  _embedded?: { venues?: TmVenue[] };
}

function tmCategory(e: TmEvent): Category {
  const c = e.classifications?.[0];
  const seg = c?.segment?.name ?? '';
  const genre = `${c?.genre?.name ?? ''} ${c?.subGenre?.name ?? ''}`;
  if (c?.family) return 'family';
  if (/comedy/i.test(genre)) return 'stage';
  if (seg === 'Music') return /dance|swing|latin|salsa/i.test(genre) && /dance/i.test(e.name) ? 'dance' : 'music';
  if (seg === 'Sports') return 'sports';
  if (seg === 'Arts & Theatre') return /fine art|exhibit|museum/i.test(genre) ? 'arts' : 'stage';
  if (seg === 'Film') return 'arts';
  return classify(e.name, genre, 'social');
}

export function fromTicketmaster(e: TmEvent): Event | null {
  const v = e._embedded?.venues?.[0];
  const lat = Number(v?.location?.latitude);
  const lng = Number(v?.location?.longitude);
  if (!Number.isFinite(lat) || !Number.isFinite(lng) || (lat === 0 && lng === 0)) return null;
  const status = e.dates?.status?.code;
  if (status === 'cancelled' || status === 'postponed') return null;
  const startText = e.dates?.start?.dateTime;
  let start = startText ? Date.parse(startText) : NaN;
  let allDay = false;
  if (!Number.isFinite(start) && e.dates?.start?.localDate) {
    const [y, m, d] = e.dates.start.localDate.split('-').map(Number);
    start = new Date(y, m - 1, d).getTime();
    allDay = true;
  }
  if (!Number.isFinite(start)) return null;
  const endText = e.dates?.end?.dateTime;
  const end = endText ? Date.parse(endText) : undefined;
  const pr = e.priceRanges?.[0];
  const city = [v?.city?.name, v?.state?.stateCode].filter(Boolean).join(', ');
  return {
    id: `tm:${e.id}`,
    title: e.name.trim(),
    category: tmCategory(e),
    start,
    end: end && Number.isFinite(end) ? end : undefined,
    allDay,
    venue: v?.name ?? '',
    address: [v?.address?.line1, city].filter(Boolean).join(', '),
    lat,
    lng,
    description: cleanText([e.info, e.pleaseNote].filter(Boolean).join('\n\n')),
    price: pr ? money(pr.min, pr.max, pr.currency) : '',
    url: e.url,
    source: 'ticketmaster',
    sourceName: 'Ticketmaster',
  };
}

// ---------- WordPress sites running The Events Calendar ----------

export interface TribeEvent {
  id: number;
  title: string;
  description?: string;
  url?: string;
  utc_start_date?: string; // "2026-12-05 00:00:00"
  utc_end_date?: string;
  all_day?: boolean;
  cost?: string;
  categories?: { name?: string }[];
  venue?: { venue?: string; address?: string; city?: string; stateprovince?: string; geo_lat?: number | string; geo_lng?: number | string } | unknown[];
}

const utc = (s?: string) => (s ? Date.parse(s.replace(' ', 'T') + 'Z') : NaN);

/** Returns the event, or a version still missing its place (lat/lng NaN) for the caller to look up. */
export function fromTribe(e: TribeEvent, site: { id: string; name: string }): Event | null {
  const start = utc(e.utc_start_date);
  if (!Number.isFinite(start)) return null;
  const end = utc(e.utc_end_date);
  const venue = Array.isArray(e.venue) ? undefined : e.venue;
  const title = cleanText(e.title);
  const desc = cleanText(e.description);
  const tags = (e.categories ?? []).map((c) => c.name ?? '').join(' ');
  const cost = cleanText(e.cost);
  return {
    id: `wp:${site.id}:${e.id}`,
    title,
    category: classify(title, `${tags} ${desc}`, 'social'),
    start,
    end: Number.isFinite(end) && end > start ? end : undefined,
    allDay: !!e.all_day,
    venue: cleanText(venue?.venue ?? ''),
    address: [venue?.address, venue?.city, venue?.stateprovince].filter(Boolean).join(', '),
    lat: Number(venue?.geo_lat ?? NaN),
    lng: Number(venue?.geo_lng ?? NaN),
    description: desc.slice(0, 2000),
    price: /^(0|free|\$0(\.00)?)$/i.test(cost) ? 'Free' : cost,
    url: e.url,
    source: 'wordpress',
    sourceName: site.name,
  };
}

// ---------- Calendar files ----------

/** The place part of a LOCATION line, split into a venue name and an address when it reads like "Venue, 123 Main St, Town". */
export function splitLocation(location: string): { venue: string; address: string } {
  const loc = location.replace(/\s+/g, ' ').trim();
  if (!loc) return { venue: '', address: '' };
  const parts = loc.split(',').map((p) => p.trim());
  if (parts.length > 1 && !/^\d/.test(parts[0])) return { venue: parts[0], address: parts.slice(1).join(', ') };
  return { venue: '', address: loc };
}

export function fromIcs(e: IcsEvent, feed: Pick<Feed, 'id' | 'name'>, where?: { lat: number; lng: number } | null): Event | null {
  const point = e.geo ?? where;
  if (!point || !e.title) return null;
  const { venue, address } = splitLocation(e.location);
  const desc = cleanText(e.description);
  const urlInText = !e.url ? desc.match(/https?:\/\/[^\s<>"]+/)?.[0] : undefined;
  return {
    id: `cal:${feed.id}:${e.uid}`,
    title: e.title,
    category: classify(e.title, `${e.categories.join(' ')} ${desc}`, 'social'),
    start: e.start,
    end: e.end,
    allDay: e.allDay,
    venue,
    address,
    lat: point.lat,
    lng: point.lng,
    description: desc.slice(0, 2000),
    price: /\bfree\b/i.test(`${e.title} ${desc.slice(0, 300)}`) ? 'Free' : '',
    url: e.url || urlInText,
    source: 'calendar',
    sourceName: feed.name,
  };
}

// ---------- The studio's nightly city files ----------

/** One event as the nightly job writes it. Same fields as Event, checked on the way in. */
export function fromCityFile(x: unknown): Event | null {
  if (!x || typeof x !== 'object') return null;
  const o = x as Record<string, unknown>;
  const num = (v: unknown) => (typeof v === 'number' && Number.isFinite(v) ? v : NaN);
  const str = (v: unknown) => (typeof v === 'string' ? v : '');
  const start = num(o.start);
  const lat = num(o.lat);
  const lng = num(o.lng);
  if (!str(o.id) || !str(o.title) || !Number.isFinite(start) || !Number.isFinite(lat) || !Number.isFinite(lng)) return null;
  const end = num(o.end);
  return {
    id: `city:${str(o.id)}`,
    title: str(o.title).slice(0, 200),
    category: isCategory(o.category) ? o.category : classify(str(o.title)),
    start,
    end: Number.isFinite(end) && end > start ? end : undefined,
    allDay: o.allDay === true,
    venue: str(o.venue),
    address: str(o.address),
    lat,
    lng,
    description: str(o.description).slice(0, 2000),
    price: str(o.price),
    url: /^https?:\/\//.test(str(o.url)) ? str(o.url) : undefined,
    source: 'city',
    sourceName: str(o.sourceName) || 'Local calendars',
  };
}

// ---------- Links people paste ----------

export interface FeedTarget {
  kind: 'calendar' | 'wordpress';
  /** The address the app actually fetches. */
  url: string;
}

/**
 * Works out what a pasted link is and where to fetch it:
 *  - webcal://… → https://…
 *  - a public Google Calendar page or embed link → its .ics file
 *  - a WordPress site (or its /events/ page) → The Events Calendar's JSON
 *  - anything ending in .ics or with "ical" in it → a calendar file
 * Returns null when it is not a web address at all.
 */
export function feedTarget(input: string): FeedTarget | null {
  let text = input.trim();
  if (!text) return null;
  if (/^webcals?:\/\//i.test(text)) text = text.replace(/^webcals?:\/\//i, 'https://');
  if (!/^https?:\/\//i.test(text)) text = `https://${text}`;
  let u: URL;
  try {
    u = new URL(text);
  } catch {
    return null;
  }
  if (!u.hostname.includes('.')) return null;

  if (u.hostname === 'calendar.google.com') {
    const src = u.searchParams.get('src') ?? u.searchParams.get('cid');
    if (src) {
      let id = src;
      // "cid" links carry the calendar id in base64.
      if (u.searchParams.get('cid') && !src.includes('@')) {
        try {
          id = atob(src.replace(/-/g, '+').replace(/_/g, '/'));
        } catch {
          id = src;
        }
      }
      return { kind: 'calendar', url: `https://calendar.google.com/calendar/ical/${encodeURIComponent(id)}/public/basic.ics` };
    }
    return { kind: 'calendar', url: u.toString() };
  }
  if (/\.ics($|\?)/i.test(u.pathname + u.search) || /ical|icalendar|\/feed\/ics/i.test(u.toString())) return { kind: 'calendar', url: u.toString() };
  if (u.pathname.includes('/wp-json/tribe/events')) return { kind: 'wordpress', url: `${u.origin}${u.pathname.replace(/\/events\/?.*$/, '/events')}` };
  // A plain website: try it as a WordPress events site. If that fails the app says so.
  const root = u.pathname.replace(/\/(events|calendar)\/?.*$/i, '').replace(/\/$/, '');
  return { kind: 'wordpress', url: `${u.origin}${root}/wp-json/tribe/events/v1/events` };
}

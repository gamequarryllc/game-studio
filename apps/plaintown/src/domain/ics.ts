import { msToWall, resolveZone, wallToMs, type Wall } from './tz';

// Reading iCalendar (.ics) files: the format behind "Subscribe to calendar"
// links, public Google Calendars, library and parks calendars, and most
// event plugins. Only what an events map needs is read: one-off and
// repeating events, with their place and link.

export interface IcsEvent {
  uid: string;
  title: string;
  description: string;
  location: string;
  url: string;
  categories: string[];
  geo?: { lat: number; lng: number };
  start: number;
  end?: number;
  allDay: boolean;
}

interface Prop {
  name: string;
  params: Record<string, string>;
  value: string;
}

/** Joins folded lines (a line that starts with a space continues the one before). */
function unfold(text: string): string[] {
  return text.replace(/\r\n|\r/g, '\n').replace(/\n[ \t]/g, '').split('\n');
}

function parseLine(line: string): Prop | null {
  // NAME;PARAM=VALUE;PARAM="quoted:value":the value
  let i = 0;
  let inQuote = false;
  for (; i < line.length; i++) {
    const ch = line[i];
    if (ch === '"') inQuote = !inQuote;
    else if (ch === ':' && !inQuote) break;
  }
  if (i >= line.length) return null;
  const head = line.slice(0, i);
  const value = line.slice(i + 1);
  const [rawName, ...rawParams] = head.split(/;(?=(?:[^"]*"[^"]*")*[^"]*$)/);
  const params: Record<string, string> = {};
  for (const p of rawParams) {
    const eq = p.indexOf('=');
    if (eq > 0) params[p.slice(0, eq).toUpperCase()] = p.slice(eq + 1).replace(/^"|"$/g, '');
  }
  return { name: rawName.toUpperCase(), params, value };
}

export function unescapeText(v: string): string {
  return v
    .replace(/\\n/gi, '\n')
    .replace(/\\([,;\\])/g, '$1')
    .trim();
}

interface DateValue {
  wall: Wall;
  zone: string | null;
  allDay: boolean;
}

function parseDate(prop: Prop): DateValue | null {
  const v = prop.value.trim();
  const m = v.match(/^(\d{4})(\d{2})(\d{2})(?:T(\d{2})(\d{2})(\d{2})?(Z)?)?$/);
  if (!m) return null;
  const allDay = prop.params.VALUE === 'DATE' || m[4] === undefined;
  const wall: Wall = { y: +m[1], mo: +m[2], d: +m[3], h: allDay ? 0 : +m[4], mi: allDay ? 0 : +m[5], s: allDay ? 0 : +(m[6] ?? 0) };
  const zone = m[7] ? 'UTC' : allDay ? null : resolveZone(prop.params.TZID);
  return { wall, zone, allDay };
}

const toMs = (d: DateValue) => wallToMs(d.wall, d.zone);

/** PT1H30M, P1D, -PT15M → milliseconds. */
export function parseDuration(v: string): number | null {
  const m = v.trim().match(/^([+-])?P(?:(\d+)W)?(?:(\d+)D)?(?:T(?:(\d+)H)?(?:(\d+)M)?(?:(\d+)S)?)?$/);
  if (!m) return null;
  const sign = m[1] === '-' ? -1 : 1;
  const [w, d, h, mi, s] = [m[2], m[3], m[4], m[5], m[6]].map((x) => +(x ?? 0));
  return sign * ((((w * 7 + d) * 24 + h) * 60 + mi) * 60 + s) * 1000;
}

interface RawEvent {
  props: Prop[];
}

function first(ev: RawEvent, name: string): Prop | undefined {
  return ev.props.find((p) => p.name === name);
}

function all(ev: RawEvent, name: string): Prop[] {
  return ev.props.filter((p) => p.name === name);
}

/** Reads the VEVENTs out of a calendar file. */
function rawEvents(text: string): RawEvent[] {
  const out: RawEvent[] = [];
  let current: RawEvent | null = null;
  let depth = 0; // inside a VALARM or similar within the event
  for (const line of unfold(text)) {
    if (!line) continue;
    const upper = line.toUpperCase();
    if (upper === 'BEGIN:VEVENT') {
      current = { props: [] };
      depth = 0;
    } else if (upper === 'END:VEVENT') {
      if (current) out.push(current);
      current = null;
    } else if (current) {
      if (upper.startsWith('BEGIN:')) depth++;
      else if (upper.startsWith('END:')) depth = Math.max(0, depth - 1);
      else if (depth === 0) {
        const p = parseLine(line);
        if (p) current.props.push(p);
      }
    }
  }
  return out;
}

const DAY_CODES = ['SU', 'MO', 'TU', 'WE', 'TH', 'FR', 'SA'];

interface Rule {
  freq: 'DAILY' | 'WEEKLY' | 'MONTHLY' | 'YEARLY';
  interval: number;
  count?: number;
  until?: number;
  byDay: { n: number; day: number }[];
  byMonthDay: number[];
}

function parseRule(v: string, zone: string | null): Rule | null {
  const parts: Record<string, string> = {};
  for (const kv of v.split(';')) {
    const [k, val] = kv.split('=');
    if (k && val) parts[k.toUpperCase()] = val;
  }
  const freq = parts.FREQ as Rule['freq'];
  if (!['DAILY', 'WEEKLY', 'MONTHLY', 'YEARLY'].includes(freq)) return null;
  let until: number | undefined;
  if (parts.UNTIL) {
    const d = parseDate({ name: 'UNTIL', params: {}, value: parts.UNTIL });
    if (d) until = d.allDay ? wallToMs({ ...d.wall, h: 23, mi: 59, s: 59 }, zone) : wallToMs(d.wall, d.zone ?? zone);
  }
  const byDay = (parts.BYDAY ?? '')
    .split(',')
    .filter(Boolean)
    .map((t) => {
      const m = t.match(/^([+-]?\d+)?([A-Z]{2})$/);
      return m ? { n: m[1] ? +m[1] : 0, day: DAY_CODES.indexOf(m[2]) } : null;
    })
    .filter((x): x is { n: number; day: number } => x !== null && x.day >= 0);
  const byMonthDay = (parts.BYMONTHDAY ?? '').split(',').filter(Boolean).map(Number).filter(Number.isFinite);
  return { freq, interval: Math.max(1, +(parts.INTERVAL ?? 1) || 1), count: parts.COUNT ? +parts.COUNT : undefined, until, byDay, byMonthDay };
}

function daysInMonth(y: number, mo: number): number {
  return new Date(Date.UTC(y, mo, 0)).getUTCDate();
}

function weekday(y: number, mo: number, d: number): number {
  return new Date(Date.UTC(y, mo - 1, d)).getUTCDay();
}

function addDays(w: Wall, n: number): Wall {
  const t = new Date(Date.UTC(w.y, w.mo - 1, w.d + n));
  return { ...w, y: t.getUTCFullYear(), mo: t.getUTCMonth() + 1, d: t.getUTCDate() };
}

/** The days of one month that match BYDAY entries such as 2TU or -1FR or plain WE. */
function monthDaysByDay(y: number, mo: number, byDay: Rule['byDay']): number[] {
  const out = new Set<number>();
  const len = daysInMonth(y, mo);
  for (const { n, day } of byDay) {
    const hits: number[] = [];
    for (let d = 1; d <= len; d++) if (weekday(y, mo, d) === day) hits.push(d);
    if (n === 0) hits.forEach((d) => out.add(d));
    else {
      const pick = n > 0 ? hits[n - 1] : hits[hits.length + n];
      if (pick) out.add(pick);
    }
  }
  return [...out].sort((a, b) => a - b);
}

/**
 * The start times of a repeating event, in order, from its first time until
 * `to`, keeping only those that end after `from`. Repeats are counted in the
 * event's own wall-clock time so a 7 PM class stays at 7 PM across clock changes.
 */
export function expand(startWall: Wall, zone: string | null, rule: Rule, from: number, to: number, length: number, limit = 400): number[] {
  const out: number[] = [];
  let produced = 0;
  const push = (w: Wall): boolean => {
    const ms = wallToMs(w, zone);
    if (ms < wallToMs(startWall, zone)) return true;
    if (rule.until !== undefined && ms > rule.until) return false;
    if (ms >= to) return false;
    produced++;
    if (rule.count !== undefined && produced > rule.count) return false;
    if (ms + length > from) out.push(ms);
    return out.length < limit;
  };

  // Safety: never walk more than ~5 years of periods.
  const maxSteps = 2000;
  if (rule.freq === 'DAILY') {
    let w = startWall;
    for (let i = 0; i < maxSteps * 2; i++) {
      if (rule.byDay.length && !rule.byDay.some((b) => b.day === weekday(w.y, w.mo, w.d))) {
        w = addDays(w, rule.interval);
        continue;
      }
      if (!push(w)) break;
      w = addDays(w, rule.interval);
    }
  } else if (rule.freq === 'WEEKLY') {
    const days = rule.byDay.length ? [...new Set(rule.byDay.map((b) => b.day))].sort((a, b) => a - b) : [weekday(startWall.y, startWall.mo, startWall.d)];
    // Start of the event's week (Sunday), then step whole weeks.
    let weekStart = addDays(startWall, -weekday(startWall.y, startWall.mo, startWall.d));
    let go = true;
    for (let i = 0; i < maxSteps && go; i++) {
      for (const day of days) {
        if (!push(addDays(weekStart, day))) {
          go = false;
          break;
        }
      }
      weekStart = addDays(weekStart, 7 * rule.interval);
    }
  } else if (rule.freq === 'MONTHLY') {
    let y = startWall.y;
    let mo = startWall.mo;
    let go = true;
    for (let i = 0; i < maxSteps && go; i++) {
      let days: number[];
      if (rule.byDay.length) days = monthDaysByDay(y, mo, rule.byDay);
      else if (rule.byMonthDay.length) days = rule.byMonthDay.map((d) => (d < 0 ? daysInMonth(y, mo) + d + 1 : d)).filter((d) => d >= 1 && d <= daysInMonth(y, mo)).sort((a, b) => a - b);
      else days = startWall.d <= daysInMonth(y, mo) ? [startWall.d] : [];
      for (const d of days) {
        if (!push({ ...startWall, y, mo, d })) {
          go = false;
          break;
        }
      }
      mo += rule.interval;
      while (mo > 12) {
        mo -= 12;
        y++;
      }
    }
  } else {
    for (let y = startWall.y, i = 0; i < 200; y += rule.interval, i++) {
      if (startWall.mo === 2 && startWall.d === 29 && daysInMonth(y, 2) < 29) continue;
      if (!push({ ...startWall, y })) break;
    }
  }
  return out;
}

/**
 * Every event in the file that is on between `from` and `to`, with repeating
 * events opened out into one entry per time. Cancelled events are left out.
 */
export function parseIcs(text: string, from: number, to: number): IcsEvent[] {
  const raws = rawEvents(text);
  // Changed or cancelled single times of a repeating event: UID + original start.
  const overrides = new Map<string, RawEvent>();
  for (const ev of raws) {
    const rid = first(ev, 'RECURRENCE-ID');
    const uid = first(ev, 'UID')?.value ?? '';
    if (rid) {
      const d = parseDate(rid);
      if (d) overrides.set(`${uid}|${toMs(d)}`, ev);
    }
  }

  const out: IcsEvent[] = [];
  for (const ev of raws) {
    if (first(ev, 'RECURRENCE-ID')) continue;
    const dtstart = first(ev, 'DTSTART');
    const start = dtstart ? parseDate(dtstart) : null;
    if (!start) continue;
    const uid = first(ev, 'UID')?.value ?? `${first(ev, 'SUMMARY')?.value ?? ''}@${dtstart?.value}`;
    const startMs = toMs(start);
    const dtend = first(ev, 'DTEND');
    const endVal = dtend ? parseDate(dtend) : null;
    const dur = first(ev, 'DURATION');
    let length = endVal ? toMs(endVal) - startMs : dur ? (parseDuration(dur.value) ?? 0) : 0;
    if (!(length > 0)) length = 0;

    const base = describe(ev);
    if (first(ev, 'STATUS')?.value.toUpperCase() === 'CANCELLED') continue;

    const rruleProp = first(ev, 'RRULE');
    const rule = rruleProp ? parseRule(rruleProp.value, start.zone) : null;
    const excluded = new Set<number>();
    for (const ex of all(ev, 'EXDATE')) {
      for (const part of ex.value.split(',')) {
        const d = parseDate({ ...ex, value: part });
        if (d) excluded.add(wallToMs(d.wall, d.zone ?? start.zone));
      }
    }
    const extra: number[] = [];
    for (const r of all(ev, 'RDATE')) {
      for (const part of r.value.split(',')) {
        const d = parseDate({ ...r, value: part });
        if (d) extra.push(wallToMs(d.wall, d.zone ?? start.zone));
      }
    }

    const starts = rule ? expand(start.wall, start.zone, rule, from, to, Math.max(length, 1)) : startMs + Math.max(length, 1) > from && startMs < to ? [startMs] : [];
    for (const x of extra) if (x + Math.max(length, 1) > from && x < to) starts.push(x);

    for (const s of starts) {
      if (excluded.has(s)) continue;
      const override = overrides.get(`${uid}|${s}`);
      if (override) {
        if (first(override, 'STATUS')?.value.toUpperCase() === 'CANCELLED') continue;
        const os = first(override, 'DTSTART');
        const od = os ? parseDate(os) : null;
        if (!od) continue;
        const oStart = toMs(od);
        const oe = first(override, 'DTEND');
        const oEnd = oe ? parseDate(oe) : null;
        const more = describe(override);
        out.push({ ...base, ...stripEmpty(more), uid: `${uid}|${s}`, start: oStart, end: oEnd ? toMs(oEnd) : length ? oStart + length : undefined, allDay: od.allDay });
        continue;
      }
      out.push({ ...base, uid: rule ? `${uid}|${s}` : uid, start: s, end: length ? s + length : undefined, allDay: start.allDay });
    }
  }
  return out.sort((a, b) => a.start - b.start);
}

function describe(ev: RawEvent): Omit<IcsEvent, 'uid' | 'start' | 'end' | 'allDay'> {
  const geoProp = first(ev, 'GEO')?.value.split(/[;,]/).map(Number);
  const geo = geoProp && geoProp.length === 2 && geoProp.every(Number.isFinite) && !(geoProp[0] === 0 && geoProp[1] === 0) ? { lat: geoProp[0], lng: geoProp[1] } : undefined;
  return {
    title: unescapeText(first(ev, 'SUMMARY')?.value ?? ''),
    description: unescapeText(first(ev, 'DESCRIPTION')?.value ?? ''),
    location: unescapeText(first(ev, 'LOCATION')?.value ?? ''),
    url: (first(ev, 'URL')?.value ?? '').trim(),
    categories: all(ev, 'CATEGORIES').flatMap((p) => p.value.split(',').map(unescapeText)).filter(Boolean),
    geo,
  };
}

function stripEmpty<T extends object>(o: T): Partial<T> {
  const out: Partial<T> = {};
  for (const [k, v] of Object.entries(o)) {
    if (v === '' || v === undefined || (Array.isArray(v) && v.length === 0)) continue;
    (out as Record<string, unknown>)[k] = v;
  }
  return out;
}

/** The calendar's own name (X-WR-CALNAME), when it gives one. */
export function calendarName(text: string): string {
  for (const line of unfold(text.slice(0, 20000))) {
    if (line.toUpperCase().startsWith('X-WR-CALNAME')) {
      const p = parseLine(line);
      if (p) return unescapeText(p.value);
    }
    if (line.toUpperCase() === 'BEGIN:VEVENT') break;
  }
  return '';
}

export { msToWall };

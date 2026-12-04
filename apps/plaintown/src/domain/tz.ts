// Turning a wall-clock time in a named time zone ("7:30 PM in America/New_York")
// into a moment, using the time zone data the phone already has (Intl).

// Calendars written by Outlook and Exchange name zones the Windows way.
const WINDOWS_ZONES: Record<string, string> = {
  'Eastern Standard Time': 'America/New_York',
  'Central Standard Time': 'America/Chicago',
  'Mountain Standard Time': 'America/Denver',
  'US Mountain Standard Time': 'America/Phoenix',
  'Pacific Standard Time': 'America/Los_Angeles',
  'Alaskan Standard Time': 'America/Anchorage',
  'Hawaiian Standard Time': 'Pacific/Honolulu',
  'Atlantic Standard Time': 'America/Halifax',
  'GMT Standard Time': 'Europe/London',
  'W. Europe Standard Time': 'Europe/Berlin',
  'Romance Standard Time': 'Europe/Paris',
  'Central Europe Standard Time': 'Europe/Budapest',
  'AUS Eastern Standard Time': 'Australia/Sydney',
};

const formatters = new Map<string, Intl.DateTimeFormat | null>();

function formatter(zone: string): Intl.DateTimeFormat | null {
  if (!formatters.has(zone)) {
    try {
      formatters.set(
        zone,
        new Intl.DateTimeFormat('en-US', { timeZone: zone, hourCycle: 'h23', year: 'numeric', month: 'numeric', day: 'numeric', hour: 'numeric', minute: 'numeric', second: 'numeric' }),
      );
    } catch {
      formatters.set(zone, null);
    }
  }
  return formatters.get(zone) ?? null;
}

/** A zone name the phone understands, or null. Accepts IANA names, Windows names and "/mozilla.org/…/America/New_York" style prefixes. */
export function resolveZone(name: string | undefined): string | null {
  if (!name) return null;
  let zone = name.trim().replace(/^"|"$/g, '');
  if (WINDOWS_ZONES[zone]) zone = WINDOWS_ZONES[zone];
  const iana = zone.match(/[A-Za-z]+\/[A-Za-z_]+(?:\/[A-Za-z_]+)?$/);
  if (iana && !formatter(zone)) zone = iana[0];
  if (zone === 'UTC' || zone === 'GMT' || zone === 'Etc/UTC') return 'UTC';
  return formatter(zone) ? zone : null;
}

/** How far the zone is ahead of UTC at that moment, in milliseconds. */
function offsetAt(ms: number, zone: string): number {
  const f = formatter(zone);
  if (!f) return 0;
  const parts: Record<string, number> = {};
  for (const p of f.formatToParts(new Date(ms))) if (p.type !== 'literal') parts[p.type] = Number(p.value);
  const asUtc = Date.UTC(parts.year, parts.month - 1, parts.day, parts.hour === 24 ? 0 : parts.hour, parts.minute, parts.second);
  return asUtc - Math.floor(ms / 1000) * 1000;
}

export interface Wall {
  y: number;
  mo: number; // 1-12
  d: number;
  h: number;
  mi: number;
  s: number;
}

/**
 * The moment a wall-clock time happens in a zone. With no zone (or one the
 * phone does not know) the phone's own zone is used, which is right for a
 * "floating" calendar time.
 */
export function wallToMs(w: Wall, zone: string | null): number {
  if (zone === 'UTC') return Date.UTC(w.y, w.mo - 1, w.d, w.h, w.mi, w.s);
  if (!zone) return new Date(w.y, w.mo - 1, w.d, w.h, w.mi, w.s).getTime();
  const guess = Date.UTC(w.y, w.mo - 1, w.d, w.h, w.mi, w.s);
  let ms = guess - offsetAt(guess, zone);
  // Around a clock change the offset at the guess and at the answer can differ; one more pass settles it.
  const again = guess - offsetAt(ms, zone);
  if (again !== ms) ms = again;
  return ms;
}

/** The wall-clock date and time of a moment in a zone (or the phone's own). */
export function msToWall(ms: number, zone: string | null): Wall {
  if (zone === 'UTC') {
    const d = new Date(ms);
    return { y: d.getUTCFullYear(), mo: d.getUTCMonth() + 1, d: d.getUTCDate(), h: d.getUTCHours(), mi: d.getUTCMinutes(), s: d.getUTCSeconds() };
  }
  if (!zone) {
    const d = new Date(ms);
    return { y: d.getFullYear(), mo: d.getMonth() + 1, d: d.getDate(), h: d.getHours(), mi: d.getMinutes(), s: d.getSeconds() };
  }
  const d = new Date(ms + offsetAt(ms, zone));
  return { y: d.getUTCFullYear(), mo: d.getUTCMonth() + 1, d: d.getUTCDate(), h: d.getUTCHours(), mi: d.getUTCMinutes(), s: d.getUTCSeconds() };
}

// Weeks run Saturday to Friday, the way spring breaks and rentals usually do.
// Dates are plain ISO strings ("2027-03-13") handled in UTC, so a week is the
// same week whatever time zone the phone is in.

const DAY = 86_400_000;
const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

/** The season the dataset covers. */
export const SEASON_FIRST = '2027-02-06';
export const SEASON_LAST = '2027-08-28';

export function toDay(iso: string): number {
  return Math.floor(Date.parse(`${iso}T00:00:00Z`) / DAY);
}

export function fromDay(day: number): string {
  return new Date(day * DAY).toISOString().slice(0, 10);
}

export function addDays(iso: string, n: number): string {
  return fromDay(toDay(iso) + n);
}

/** The Saturday on or before a date. */
export function weekStartOf(iso: string): string {
  const day = toDay(iso);
  // 1970-01-01 was a Thursday; Saturday is two days later.
  const offset = (((day - 2) % 7) + 7) % 7;
  return fromDay(day - offset);
}

export function weekEnd(start: string): string {
  return addDays(start, 6);
}

/** Every week of the season, Saturday starts. */
export function seasonWeeks(): string[] {
  const out: string[] = [];
  for (let d = SEASON_FIRST; d <= SEASON_LAST; d = addDays(d, 7)) out.push(d);
  return out;
}

/** Today's week if it is in the season; otherwise the nearest season week. */
export function defaultWeek(todayIso: string): string {
  const week = weekStartOf(todayIso);
  if (week < SEASON_FIRST) return SEASON_FIRST;
  if (week > SEASON_LAST) return SEASON_LAST;
  return week;
}

/** Days two inclusive ranges share. */
export function overlapDays(aStart: string, aEnd: string, bStart: string, bEnd: string): number {
  const from = Math.max(toDay(aStart), toDay(bStart));
  const to = Math.min(toDay(aEnd), toDay(bEnd));
  return Math.max(0, to - from + 1);
}

export function shortDate(iso: string): string {
  return `${MONTHS[Number(iso.slice(5, 7)) - 1]} ${Number(iso.slice(8, 10))}`;
}

/** "Mar 13 to 19" or "Feb 27 to Mar 5". */
export function weekLabel(start: string): string {
  const end = weekEnd(start);
  const sameMonth = start.slice(5, 7) === end.slice(5, 7);
  return `${shortDate(start)} to ${sameMonth ? Number(end.slice(8, 10)) : shortDate(end)}`;
}

/** "Mar 26 to 28", "May 1" for one day. */
export function rangeLabel(start: string, end: string): string {
  if (start === end) return shortDate(start);
  const sameMonth = start.slice(5, 7) === end.slice(5, 7);
  return `${shortDate(start)} to ${sameMonth ? Number(end.slice(8, 10)) : shortDate(end)}`;
}

/** The first and last day the calendar offers. */
export const CAL_FIRST = '2027-02-01';
export const CAL_LAST = '2027-08-31';

export function daysBetween(first: string, last: string): string[] {
  const out: string[] = [];
  for (let d = first; d <= last; d = addDays(d, 1)) out.push(d);
  return out;
}

/** Nights in a stay from start to end. */
export function nights(start: string, end: string): number {
  return toDay(end) - toDay(start);
}

/** The month grid for a calendar: weeks of 7 (Sunday first), null outside the month. */
export function monthGrid(year: number, month: number): (string | null)[][] {
  const first = `${year}-${String(month).padStart(2, '0')}-01`;
  const lead = (((toDay(first) - 3) % 7) + 7) % 7; // 1970-01-04 was a Sunday
  const cells: (string | null)[] = Array(lead).fill(null);
  for (let d = first; d.slice(5, 7) === first.slice(5, 7); d = addDays(d, 1)) cells.push(d);
  while (cells.length % 7) cells.push(null);
  const rows: (string | null)[][] = [];
  for (let i = 0; i < cells.length; i += 7) rows.push(cells.slice(i, i + 7));
  return rows;
}

export const MONTH_NAMES = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];

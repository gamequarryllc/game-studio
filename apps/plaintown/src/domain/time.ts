import type { Event } from './types';

// When things are on, in the phone's own time. A "night" runs until 4 AM, so
// a show at 1 AM still counts as tonight, and a "day" starts at 5 AM.

export type WindowKind = 'tonight' | 'tomorrow' | 'weekend' | 'week' | 'day';

export interface TimeWindow {
  kind: WindowKind;
  from: number;
  to: number;
}

const HOUR = 3_600_000;
const NIGHT_ENDS = 4;
const DAY_STARTS = 5;
/** How long an event with no end time is taken to last. */
export const DEFAULT_LENGTH = 2 * HOUR;

function at(base: Date, dayOffset: number, hour: number): number {
  return new Date(base.getFullYear(), base.getMonth(), base.getDate() + dayOffset, hour, 0, 0, 0).getTime();
}

/** The calendar day (local midnight) a moment belongs to, counting the small hours as the night before. */
export function nightOf(ms: number): Date {
  const d = new Date(ms);
  if (d.getHours() < NIGHT_ENDS) d.setDate(d.getDate() - 1);
  return new Date(d.getFullYear(), d.getMonth(), d.getDate());
}

function dateOnly(ms: number): Date {
  const d = new Date(ms);
  return new Date(d.getFullYear(), d.getMonth(), d.getDate());
}

/**
 * The day the filters count from. Until 2 AM that is still the night before;
 * from 2 AM the night is as good as over, so "tonight" means the coming evening.
 */
export function anchorDay(now: number): Date {
  const h = new Date(now).getHours();
  return h >= 2 && h < NIGHT_ENDS ? dateOnly(now) : nightOf(now);
}

export function windowFor(kind: WindowKind, now: number, day?: number): TimeWindow {
  const today = anchorDay(now);
  switch (kind) {
    case 'tonight':
      return { kind, from: now, to: at(today, 1, NIGHT_ENDS) };
    case 'tomorrow':
      return { kind, from: at(today, 1, DAY_STARTS), to: at(today, 2, NIGHT_ENDS) };
    case 'week':
      return { kind, from: now, to: at(today, 8, NIGHT_ENDS) };
    case 'weekend': {
      const dow = today.getDay(); // 0 Sunday … 6 Saturday
      if (dow === 0 || dow === 6 || (dow === 5 && new Date(now).getHours() >= 17)) {
        // Already the weekend: from now to the small hours of Monday.
        const toMonday = dow === 0 ? 1 : dow === 6 ? 2 : 3;
        return { kind, from: now, to: at(today, toMonday, NIGHT_ENDS) };
      }
      const toFriday = 5 - dow;
      return { kind, from: at(today, toFriday, 17), to: at(today, toFriday + 3, NIGHT_ENDS) };
    }
    case 'day': {
      // A picked day arrives as its local midnight; read it as that date, not as the night before.
      const picked = day === undefined ? today : dateOnly(day);
      const start = at(picked, 0, DAY_STARTS);
      return { kind, from: picked.getTime() === today.getTime() ? Math.max(Math.min(start, now), now) : start, to: at(picked, 1, NIGHT_ENDS) };
    }
  }
}

export function endOf(e: Pick<Event, 'start' | 'end' | 'allDay'>): number {
  if (e.end && e.end > e.start) return e.end;
  return e.start + (e.allDay ? 24 * HOUR : DEFAULT_LENGTH);
}

/** True when the event is on at any point in the window and has not finished. */
export function inWindow(e: Pick<Event, 'start' | 'end' | 'allDay'>, w: TimeWindow): boolean {
  return e.start < w.to && endOf(e) > w.from;
}

/** The next 14 days as local midnights, for the day picker. */
export function nextDays(now: number, count = 14): number[] {
  const today = anchorDay(now);
  return Array.from({ length: count }, (_, i) => at(today, i, 0));
}

const timeFmt = (ms: number) => {
  const d = new Date(ms);
  const h = d.getHours();
  const m = d.getMinutes();
  const h12 = h % 12 === 0 ? 12 : h % 12;
  const ampm = h < 12 ? 'AM' : 'PM';
  return m === 0 ? `${h12} ${ampm}` : `${h12}:${String(m).padStart(2, '0')} ${ampm}`;
};

export function clock(ms: number): string {
  return timeFmt(ms);
}

const DAYS = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];
const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

/** "Tonight", "Tomorrow", "Saturday", or "Sat, Dec 19" further out. */
export function dayName(ms: number, now: number): string {
  const day = nightOf(ms).getTime();
  const today = anchorDay(now).getTime();
  const diff = Math.round((day - today) / (24 * HOUR));
  const d = new Date(day);
  const h = new Date(ms).getHours();
  if (diff < 0) return 'Tonight'; // the last of the small hours, after 2 AM
  if (diff === 0) return h >= 17 || h < NIGHT_ENDS ? 'Tonight' : 'Today';
  if (diff === 1) return 'Tomorrow';
  if (diff > 1 && diff < 7) return DAYS[d.getDay()];
  return `${DAYS[d.getDay()].slice(0, 3)}, ${MONTHS[d.getMonth()]} ${d.getDate()}`;
}

/** "Tonight, 8 to 11 PM", "Saturday, 10:30 AM", "Happening now, until 10 PM", "Sunday, all day". */
export function when(e: Pick<Event, 'start' | 'end' | 'allDay'>, now: number): string {
  if (e.start <= now && endOf(e) > now) {
    return e.end ? `Happening now, until ${clock(e.end)}` : 'Happening now';
  }
  // An all-day event starts at midnight, which would read as the night before: name it by its noon.
  const day = dayName(e.allDay ? e.start + 12 * HOUR : e.start, now);
  if (e.allDay) return `${day === 'Tonight' ? 'Today' : day}, all day`;
  if (e.end && e.end > e.start && e.end - e.start < 18 * HOUR) {
    const a = clock(e.start);
    const b = clock(e.end);
    // "8 to 11 PM" rather than "8 PM to 11 PM" when both sides share AM or PM.
    const sameHalf = a.slice(-2) === b.slice(-2);
    return `${day}, ${sameHalf ? a.slice(0, -3) : a} to ${b}`;
  }
  return `${day}, ${clock(e.start)}`;
}

/** Short time for list rows and pins: "8 PM", "Now", "Sat 2 PM". */
export function shortWhen(e: Pick<Event, 'start' | 'end' | 'allDay'>, now: number): string {
  if (e.start <= now && endOf(e) > now) return 'Now';
  const ref = e.allDay ? e.start + 12 * HOUR : e.start;
  const sameDay = nightOf(ref).getTime() <= anchorDay(now).getTime();
  const day = sameDay ? '' : `${DAYS[nightOf(ref).getDay()].slice(0, 3)} `;
  return e.allDay ? `${day}All day`.trim() : `${day}${clock(e.start)}`;
}

/** Label for a picked day in the day strip: "Today", "Tue 8". */
export function dayChip(day: number, now: number): string {
  const d = new Date(day);
  if (anchorDay(now).getTime() === day) return 'Today';
  return `${DAYS[d.getDay()].slice(0, 3)} ${d.getDate()}`;
}

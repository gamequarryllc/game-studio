import type { Destination, Doc } from './types';
import { addDays, shortDate } from './weeks';

// One gentle nudge per trip you've marked: a month before it starts, or a
// week before if you marked it later than that. Never more than one, never
// for a trip that has started, and none at all if you turn them off.

export interface Planned {
  key: string;
  fireAt: Date;
  /** The reminder's day, YYYY-MM-DD. */
  day: string;
  title: string;
  body: string;
  destinationId: string;
  week: string;
}

/** iOS keeps at most 64 waiting; stay well under. */
const MAX = 40;
const HOUR = 10;

function at(iso: string): Date {
  const [y, m, d] = iso.split('-').map(Number);
  return new Date(y, m - 1, d, HOUR, 0, 0);
}

export function planReminders(doc: Doc, now: Date, find: (id: string) => Destination | undefined): Planned[] {
  if (doc.remindersOff) return [];
  const out: Planned[] = [];
  for (const [key, intent] of Object.entries(doc.intents)) {
    const [id, week] = key.split('|');
    const dest = find(id);
    if (!dest || !week) continue;
    const monthDay = addDays(week, -30);
    const weekDay = addDays(week, -7);
    const day = at(monthDay) > now ? monthDay : at(weekDay) > now ? weekDay : null;
    if (!day) continue;
    const fireAt = at(day);
    const when = day === monthDay ? 'a month' : 'a week';
    const name = dest.short ?? dest.name;
    const body =
      intent.level === 'going'
        ? intent.cell
          ? `${name} is ${when} away. Have fun.`
          : `${name} is ${when} away. Drop a pin where you’re staying?`
        : intent.level === 'planning'
          ? `${name} is ${when} away. Still planning on it?`
          : `${name} is ${when} away. Still interested?`;
    out.push({ key, fireAt, day, title: `${dest.name}, ${shortDate(week)}`, body, destinationId: id, week });
  }
  return out.sort((a, b) => a.fireAt.getTime() - b.fireAt.getTime()).slice(0, MAX);
}

import { rangeLabel } from './weeks';

/** What goes to a friend: the place, your dates, and why it's the spot. */
export function shareText(name: string, start: string, end: string, why: string | undefined, schoolsOffCount: number): string {
  const reason = why ? ` ${why}${schoolsOffCount > 0 ? `, ${schoolsOffCount} schools off` : ''}.` : '';
  return `${name}, ${rangeLabel(start, end)}?${reason}`;
}

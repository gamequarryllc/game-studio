import schoolsJson from '@/data/schools.json';

import { overlapDays } from './weeks';

// Colleges' 2027 spring breaks, from each school's published calendar.

export interface School {
  name: string;
  state: string;
  /** First and last day off, ISO, inclusive. */
  start: string;
  end: string;
}

export const SCHOOLS = schoolsJson as School[];

/**
 * Schools on break for a real part of your dates (3 days, or all of a shorter
 * trip), the biggest overlap first. A break that only brushes a weekend of
 * your trip doesn't count.
 */
export function schoolsOff(start: string, end: string, schools: School[] = SCHOOLS): School[] {
  const need = Math.min(3, overlapDays(start, end, start, end));
  return schools
    .map((s) => ({ s, days: overlapDays(s.start, s.end, start, end) }))
    .filter((x) => x.days >= need && x.days > 0)
    .sort((a, b) => b.days - a.days || a.s.name.localeCompare(b.s.name))
    .map((x) => x.s);
}

export const isCollegeSpringBreak = (periodId: string) => periodId.includes(':college-spring-break:');

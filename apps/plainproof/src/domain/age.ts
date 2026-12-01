import { fromYmd, isValidYmd, toYmd } from './dates';
import type { Claim, Item } from './types';

// How old a thing is. Insurers pay the first part of a claim at actual cash
// value, which is the cost to replace minus wear for age and condition, so
// their forms ask for each item's age. It comes from the purchase date, or
// from a rough year bought when the date isn't known.

export interface Age {
  /** Whole and part years, to one decimal (from a date), or whole years (from a rough year). */
  years: number;
  /** Where it came from: the purchase date, or the owner's rough year. */
  basis: 'date' | 'year';
}

const YEAR_MS = 365.2425 * 86_400_000;

/** The item's age on a day (YYYY-MM-DD): today for an inventory, the date of loss for a claim. Null when nothing says. */
export function itemAge(item: Pick<Item, 'purchaseDate' | 'yearBought'>, onYmd: string): Age | null {
  if (!isValidYmd(onYmd)) return null;
  if (item.purchaseDate && isValidYmd(item.purchaseDate)) {
    const ms = fromYmd(onYmd).getTime() - fromYmd(item.purchaseDate).getTime();
    return { years: Math.max(0, Math.floor((ms / YEAR_MS) * 10) / 10), basis: 'date' };
  }
  if (item.yearBought !== null) return { years: Math.max(0, Number(onYmd.slice(0, 4)) - item.yearBought), basis: 'year' };
  return null;
}

/** "3 years old", "Under a year old", "About 5 years old". */
export function ageLabel(age: Age | null): string {
  if (!age) return '';
  const whole = Math.floor(age.years);
  if (age.basis === 'year') return whole < 1 ? 'Bought this year, about' : `About ${whole} ${whole === 1 ? 'year' : 'years'} old`;
  return whole < 1 ? 'Under a year old' : `${whole} ${whole === 1 ? 'year' : 'years'} old`;
}

/** The age as a spreadsheet number: 3.4 from a date, 5 from a rough year. */
export function ageCell(age: Age | null): string {
  if (!age) return '';
  return age.basis === 'date' ? age.years.toFixed(1) : String(age.years);
}

/** The day ages are worked out at: a claim's date of loss (or the day it was opened), else the day the report is made. */
export function ageDay(claim: Claim | null, generatedAt: number): string {
  if (claim) return claim.lossDate ?? toYmd(new Date(claim.openedAt));
  return toYmd(new Date(generatedAt));
}

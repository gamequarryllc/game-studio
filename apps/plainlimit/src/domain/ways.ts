// Ways to unlock: how more time is earned once the battery is empty ("Work
// for it"). Sums are the first way, and the default. The owner, 2026-11-30:
// ways to unlock can be swapped for each other ("it's just an unlock"), unlike
// one-off features such as Second thought, which change how the app behaves.
//
// So a way is kept small. Adding one takes:
//   1. an entry in WAYS below (its name, what it asks for, its words);
//   2. its screen in src/ui/ways, listed in src/ui/ways/index.ts.
// Nothing else knows which way is in use. The lock screen, the notification,
// Today and Settings take their words from here, and every way ends in the
// store's `earnTopUp`, so counting and locking never depend on the way.

import { sumsFor } from './puzzle';
import { TRY_COUNT, pushUpsFor } from './pushUps';
import type { Settings } from './types';

/** Every way to unlock there is, in the order they are offered. */
export type WayId = 'sums' | 'pushUps';

export interface Way {
  id: WayId;
  /** Its name where a way is chosen: "Sums". */
  name: string;
  /** Needs Pro. Sums, the default, never do. */
  pro: boolean;
  /** How much the next unlock asks for, given how many were earned since the recharge: each one asks for more. */
  work(alreadyEarned: number): number;
  /** That much, in words: "3 sums", "1 sum". */
  amount(count: number): string;
  /** What to do, as the end of a sentence: "solve 3 sums". */
  task(count: number): string;
  /** The same with no number, for a line that speaks of any unlock: "solve sums". */
  taskInShort: string;
  /** What the unlock screen says when there is nothing to earn: the battery still has charge, or "Work for it" is not the choice. */
  notNow: { charged: string; off: string };
  /** A way that can be tried from Settings with nothing to earn: how much the try asks for, its heading, and what it says once done. */
  practice?: { count: number; title: string; done(count: number): string };
}

export const DEFAULT_WAY: WayId = 'sums';

const sums = (count: number) => (count === 1 ? '1 sum' : `${count} sums`);
const pushUps = (count: number) => (count === 1 ? '1 push-up' : `${count} push-ups`);

export const WAYS: Readonly<Record<WayId, Way>> = {
  sums: {
    id: 'sums',
    name: 'Sums',
    pro: false,
    work: sumsFor,
    amount: sums,
    task: (count) => `solve ${sums(count)}`,
    taskInShort: 'solve sums',
    notNow: { charged: 'Sums are for when it is empty.', off: 'Sums are switched off. Choose “Work for it” in Settings to use them.' },
  },
  // Counted by the front camera (pushUps.ts). Pro: the owner, 2026-11-26, "Sums is still the default this will likely be another paid feature".
  pushUps: {
    id: 'pushUps',
    name: 'Push-ups',
    pro: true,
    work: pushUpsFor,
    amount: pushUps,
    task: (count) => `do ${pushUps(count)}`,
    taskInShort: 'do push-ups',
    notNow: { charged: 'Push-ups are for when it is empty.', off: 'Earning time is switched off. Choose “Work for it” in Settings to use it.' },
    practice: { count: TRY_COUNT, title: 'Try push-ups', done: (count) => `${pushUps(count)} counted` },
  },
};

export const WAY_IDS = Object.keys(WAYS) as readonly WayId[];

export function isWayId(value: unknown): value is WayId {
  return typeof value === 'string' && Object.prototype.hasOwnProperty.call(WAYS, value);
}

/**
 * How long each unlock lasts. `shorter` is the app's own: 15 minutes, then 10,
 * then 5 for every one after. The others give the same every time, for people
 * who find 15 minutes too generous (the owner, 2026-11-30).
 */
export type UnlockLengths = 'shorter' | 'ten' | 'five';
export const UNLOCK_LENGTHS: readonly UnlockLengths[] = ['shorter', 'ten', 'five'];
export const DEFAULT_LENGTHS: UnlockLengths = 'shorter';

/** The minutes the next unlock gives, given how many were earned since the recharge. */
export function unlockMinutes(lengths: UnlockLengths, alreadyEarned: number): number {
  if (lengths === 'ten') return 10;
  if (lengths === 'five') return 5;
  if (alreadyEarned <= 0) return 15;
  return alreadyEarned === 1 ? 10 : 5;
}

/** The two choices as they are saved. Each is missing until it is changed from the default. */
type Chosen = Pick<Settings, 'unlockWay' | 'unlockLengths'>;

export function wayOf(settings: Chosen): Way {
  return WAYS[isWayId(settings.unlockWay) ? settings.unlockWay : DEFAULT_WAY];
}

export function lengthsOf(settings: Chosen): UnlockLengths {
  return UNLOCK_LENGTHS.includes(settings.unlockLengths as UnlockLengths) ? (settings.unlockLengths as UnlockLengths) : DEFAULT_LENGTHS;
}

/** One unlock: what it asks for, and what it gives. */
export interface EarnStep {
  way: WayId;
  /** How many sums, or whatever the way counts. */
  count: number;
  minutes: number;
}

/** The next unlock, given how many were earned since the recharge. */
export function earnStep(settings: Chosen, alreadyEarned: number): EarnStep {
  const way = wayOf(settings);
  return { way: way.id, count: way.work(alreadyEarned), minutes: unlockMinutes(lengthsOf(settings), alreadyEarned) };
}

/**
 * The same unlock done the default way, sums, for a way that can't be done
 * right now (the camera is off, a dark room): the same minutes, for as many
 * sums as this unlock would have asked.
 */
export function inDefaultWay(step: EarnStep, alreadyEarned: number): EarnStep {
  return { way: DEFAULT_WAY, count: WAYS[DEFAULT_WAY].work(alreadyEarned), minutes: step.minutes };
}

/** A try of a way from Settings: a little of it, for no minutes. Null for a way with nothing to try. */
export function practiceStep(way: WayId): EarnStep | null {
  const practice = WAYS[way].practice;
  return practice ? { way, count: practice.count, minutes: 0 } : null;
}

/** "3 sums". */
export function amountWords(step: Pick<EarnStep, 'way' | 'count'>): string {
  return WAYS[step.way].amount(step.count);
}

/** "solve 3 sums for 15 more minutes": the offer, as the end of a sentence. */
export function offerWords(step: EarnStep): string {
  return `${WAYS[step.way].task(step.count)} for ${step.minutes} more minutes`;
}

/** The same, starting a sentence or on a button: "Solve 3 sums for 15 more minutes". */
export function offerLine(step: EarnStep): string {
  const words = offerWords(step);
  return words.charAt(0).toUpperCase() + words.slice(1);
}

/**
 * Whether a saved choice needs Pro: a way that does, or unlock lengths other
 * than the app's own (proposed to the owner 2026-11-30 as "the default is
 * free, changing it is Pro", like the sums' level; not yet answered). Such a
 * choice is changed rather than read around when Pro goes (`withoutProChoices`):
 * the lock screen is written by the phone from the saved settings, and it must
 * say what the app will then ask for and give.
 */
export function choiceNeedsPro(settings: Chosen): boolean {
  return wayOf(settings).pro || lengthsOf(settings) !== DEFAULT_LENGTHS;
}

/** The settings with whatever needs Pro back on the free choice. */
export function withoutProChoices<S extends Chosen>(settings: S): S {
  const next = { ...settings };
  if (wayOf(settings).pro) delete next.unlockWay;
  if (lengthsOf(settings) !== DEFAULT_LENGTHS) delete next.unlockLengths;
  return next;
}

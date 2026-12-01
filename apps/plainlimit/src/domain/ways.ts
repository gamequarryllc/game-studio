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

import { pauseMinutesFor } from './pause';
import { sumsFor } from './puzzle';
import { TRY_COUNT, pushUpsFor } from './pushUps';
import { scansFor } from './tag';
import { TRY_SENTENCES, sentencesFor } from './typing';
import type { Settings } from './types';

/** Every way to unlock there is, in the order they are offered. */
export type WayId = 'sums' | 'pushUps' | 'typing' | 'pause' | 'tag';

export interface Way {
  id: WayId;
  /** Its name where a way is chosen: "Sums". */
  name: string;
  /** Its name in a list of ways, inside a sentence: "push-ups", "a pause". */
  inWords: string;
  /** Needs Pro. Sums, the default, never do. */
  pro: boolean;
  /**
   * In the App Store copy. A way is built, then tried by the owner on a phone
   * in a test build, and only then switched on here (the owner, 2026-11-30:
   * "launch with all of them but i will choose which ones are truly tailored
   * before launch"). Test builds offer every way (`waysOffered`).
   */
  launched: boolean;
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
  /**
   * Shown as "Coming soon": on Earn time it can be seen, and what it will do
   * read, but not chosen (the owner, 2026-12-01: "nfc tag can have a tbd thing
   * on it ... that way we can see the full vision"). A saved choice of it reads
   * as sums (`wayOf`).
   */
  soon?: boolean;
  /**
   * What the phone must have for this way to be offered at all (src/platform/waysHere.ts).
   * `nfc`: an NFC reader, which an iPhone has and an iPad has not.
   */
  needs?: 'nfc';
}

export const DEFAULT_WAY: WayId = 'sums';

const sums = (count: number) => (count === 1 ? '1 sum' : `${count} sums`);
const pushUps = (count: number) => (count === 1 ? '1 push-up' : `${count} push-ups`);
const sentences = (count: number) => (count === 1 ? '1 sentence' : `${count} sentences`);
const pause = (minutes: number) => `a ${minutes}-minute pause`;
/** What a way other than sums says when "Work for it" is not the choice. */
const EARNING_OFF = 'Earning time is switched off. Choose “Work for it” in Settings to use it.';

export const WAYS: Readonly<Record<WayId, Way>> = {
  sums: {
    id: 'sums',
    name: 'Sums',
    inWords: 'sums',
    pro: false,
    launched: true,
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
    inWords: 'push-ups',
    pro: true,
    // Never yet tried by a person doing push-ups.
    launched: false,
    work: pushUpsFor,
    amount: pushUps,
    task: (count) => `do ${pushUps(count)}`,
    taskInShort: 'do push-ups',
    notNow: { charged: 'Push-ups are for when it is empty.', off: EARNING_OFF },
    practice: { count: TRY_COUNT, title: 'Try push-ups', done: (count) => `${pushUps(count)} counted` },
  },
  // A few plain sentences typed out word for word (typing.ts).
  typing: {
    id: 'typing',
    name: 'Typing',
    inWords: 'typing',
    pro: true,
    // Not yet tried on a phone.
    launched: false,
    work: sentencesFor,
    amount: sentences,
    task: (count) => `type ${sentences(count)}`,
    taskInShort: 'type sentences',
    notNow: { charged: 'Typing is for when it is empty.', off: EARNING_OFF },
    practice: { count: TRY_SENTENCES, title: 'Try typing', done: (count) => `${sentences(count)} typed` },
  },
  // A wait that grows, counted in minutes (pause.ts). Nothing to try: it is only a wait.
  pause: {
    id: 'pause',
    name: 'Pause',
    inWords: 'a pause',
    pro: true,
    // Not yet tried on a phone.
    launched: false,
    work: pauseMinutesFor,
    amount: pause,
    task: (minutes) => `take ${pause(minutes)}`,
    taskInShort: 'take a pause',
    notNow: { charged: 'A pause is for when it is empty.', off: EARNING_OFF },
  },
  // An NFC tag, paired in Settings and scanned for more time (tag.ts). It can only be chosen once a tag is paired.
  tag: {
    id: 'tag',
    name: 'Tag',
    inWords: 'a tag',
    pro: true,
    // Not yet tried on a phone, and its part of the app has never been built.
    launched: false,
    work: scansFor,
    amount: () => 'a scan of your tag',
    task: () => 'scan your tag',
    taskInShort: 'scan your tag',
    notNow: { charged: 'Your tag is for when it is empty.', off: EARNING_OFF },
    practice: { count: 1, title: 'Try your tag', done: () => 'Tag read' },
    needs: 'nfc',
    // Its Swift has never run on a phone, and the build asks for no tag reader yet (app.json).
    soon: true,
  },
};

export const WAY_IDS = Object.keys(WAYS) as readonly WayId[];

/**
 * The ways on offer in this build, in order: every way in a test build, and
 * in the App Store copy only the ones passed on a phone (`launched`). A way
 * that needs something the phone has not got is left out of both. Sums are
 * always among them.
 */
export function waysOffered(testBuild: boolean, has: { nfc: boolean } = { nfc: true }): readonly WayId[] {
  // Read from WAYS each time, not from WAY_IDS: the tests plug a made-up way in after loading.
  return (Object.keys(WAYS) as WayId[]).filter((id) => id === DEFAULT_WAY || ((testBuild || WAYS[id].launched) && (WAYS[id].needs !== 'nfc' || has.nfc)));
}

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

/** The choices as they are saved. Each is missing until it is changed from the default; the tag is missing until one is paired. */
type Chosen = Pick<Settings, 'unlockWay' | 'unlockLengths' | 'tagId'>;

/** The way in use. A tag with no tag paired is no way to unlock anything: it reads as sums. */
export function wayOf(settings: Chosen): Way {
  if (!isWayId(settings.unlockWay) || WAYS[settings.unlockWay].soon || (settings.unlockWay === 'tag' && !settings.tagId)) return WAYS[DEFAULT_WAY];
  return WAYS[settings.unlockWay];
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

const sentence = (words: string) => words.charAt(0).toUpperCase() + words.slice(1);

/**
 * The day's first three unlocks, a way and the chosen lengths together, for
 * Settings: "3 sums for 15 minutes, then 5 sums for 10, then 7 sums for 5."
 * A way that asks the same every time, or lengths that give the same every
 * time, say so once.
 */
export function ladderWords(settings: Chosen): string {
  const [first, second, third] = [0, 1, 2].map((n) => earnStep(settings, n));
  const sameWork = first.count === second.count && second.count === third.count;
  const sameTime = first.minutes === second.minutes && second.minutes === third.minutes;
  const work = sentence(amountWords(first));
  if (sameWork && sameTime) return `${work} for ${first.minutes} minutes, every time.`;
  if (sameWork) return `${work} for ${first.minutes} minutes, then ${second.minutes}, then ${third.minutes}.`;
  if (sameTime) return `${work}, then ${amountWords(second)}, then ${amountWords(third)}: ${first.minutes} minutes every time.`;
  return `${work} for ${first.minutes} minutes, then ${amountWords(second)} for ${second.minutes}, then ${amountWords(third)} for ${third.minutes}.`;
}

/** "solve 3 sums for 15 more minutes": the offer, as the end of a sentence. */
export function offerWords(step: EarnStep): string {
  return `${WAYS[step.way].task(step.count)} for ${step.minutes} more minutes`;
}

/** The same, starting a sentence or on a button: "Solve 3 sums for 15 more minutes". */
export function offerLine(step: EarnStep): string {
  return sentence(offerWords(step));
}

/** What each choice of lengths gives, in a line: "15 minutes the first time, 10 the second, then 5 each time." */
export const LENGTHS_LINE: Readonly<Record<UnlockLengths, string>> = {
  shorter: '15 minutes the first time, 10 the second, then 5 each time.',
  ten: '10 minutes, every time.',
  five: '5 minutes, every time.',
};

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

/**
 * Whether the saved way is one not offered here (`offered`, from
 * src/platform/waysHere.ts): chosen in a test build, on a phone that now runs
 * the App Store copy. It goes back to sums (`withoutUnofferedWay`), for the
 * lock screen's sake as above.
 */
export function wayNotOffered(settings: Chosen, offered: readonly WayId[]): boolean {
  return !offered.includes(wayOf(settings).id);
}

export function withoutUnofferedWay<S extends Chosen>(settings: S, offered: readonly WayId[]): S {
  if (!wayNotOffered(settings, offered)) return settings;
  const next = { ...settings };
  delete next.unlockWay;
  return next;
}

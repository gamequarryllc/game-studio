// What Plainlimit Pro adds, and how a setting reads for someone without it.
// The battery, Essentials, sums, the recharge, the settings lock, emergency
// passes, the widget and the week stay free for good (the owner, 2026-11-17).
// Pro in 1.1 is the recharge time, sum difficulty, the large widget (the
// owner, 2026-11-18), a lock message in one's own words (2026-11-21; the
// ready-made messages stay free) and Second thought (2026-11-23: it was free
// while it was being tried on a phone, and was always meant for Pro).
// A way to unlock other than sums can be Pro too (ways.ts): push-ups are (the
// owner, 2026-11-26: "Sums is still the default this will likely be another
// paid feature"), and so is every way after them and the choice of unlock
// lengths (proposed 2026-11-30; one card on the Pro screen for all of it).

import { DEFAULT_ASK_FIRST, type AskFirst } from './askFirst';
import type { SumLevel } from './puzzle';
import type { RecordView } from './record';
import type { Settings } from './types';
import { WAYS, type WayId } from './ways';

/** What Pro adds, one card each on the Pro screen, in the order they are shown. */
export type ProFeatureKey = 'secondThought' | 'earn' | 'recharge' | 'sums' | 'widget' | 'lockMessage';

export interface ProFeature {
  key: ProFeatureKey;
  title: string;
  line: string;
}

/** "push-ups, typing or a pause". */
function orList(words: readonly string[]): string {
  return words.length < 2 ? words.join('') : `${words.slice(0, -1).join(', ')} or ${words[words.length - 1]}`;
}

/** The ways to unlock that need Pro, among the ones offered in this copy of the app. */
export function proWays(offered: readonly WayId[]): readonly WayId[] {
  return offered.filter((id) => WAYS[id].pro);
}

/**
 * The card for earning time: the ways to unlock that need Pro, and the choice
 * of how long an unlock lasts. It names only the ways this copy of the app
 * offers (src/platform/waysHere.ts): the App Store copy must not promise a way
 * that is not in it yet.
 */
function earnFeature(offered: readonly WayId[]): ProFeature {
  const ways = proWays(offered).map((id) => WAYS[id].inWords);
  if (ways.length === 0) return { key: 'earn', title: 'Shorter unlocks', line: '10 or 5 minutes every time you earn more, instead of 15, 10, then 5.' };
  const list = orList(ways);
  return { key: 'earn', title: 'Ways to earn time', line: `${list.charAt(0).toUpperCase()}${list.slice(1)} instead of sums, and shorter unlocks.` };
}

export function proFeatures(offered: readonly WayId[]): readonly ProFeature[] {
  return [
    { key: 'secondThought', title: 'Second thought', line: 'A pause before the apps you open without thinking.' },
    earnFeature(offered),
    { key: 'recharge', title: 'Your recharge time', line: 'Recharge at 5 AM, 7 AM, midnight or any half hour.' },
    { key: 'sums', title: 'Sum difficulty', line: 'Easy, normal or hard sums when you earn time.' },
    { key: 'widget', title: 'Large widget', line: 'Your battery, streak, passes and week on the Home Screen.' },
    { key: 'lockMessage', title: 'Your own lock message', line: 'Your words on the screen when an app is locked.' },
  ];
}

/** Where the Pro screen opens: on the card asked for (`/pro?show=sums`), else the first. */
export function proStartIndex(show: unknown, features: readonly ProFeature[]): number {
  const at = features.findIndex((f) => f.key === show);
  return at < 0 ? 0 : at;
}

/** The sums someone gets: their choice with Pro, normal without it (a refund falls back to normal). */
export function sumLevelFor(settings: Settings, isPro: boolean): SumLevel {
  return isPro ? (settings.sumLevel ?? 'normal') : 'normal';
}

/**
 * Second thought as it runs: the saved choice with Pro, off without it. The
 * choice itself is kept, so a refund switches it off and buying again (or
 * Restore on a new iPhone) brings it back as it was.
 */
export function askFirstFor(settings: Settings, isPro: boolean): AskFirst {
  const ask = settings.askFirst ?? DEFAULT_ASK_FIRST;
  return isPro || !ask.on ? ask : { ...ask, on: false };
}

/**
 * What the large Home Screen widget draws besides the battery (Pro), saved in
 * the App Group as `plainlimit_record`. `week` is this week, Monday to Sunday:
 * u under the goal, r ran out, p partly counted, n not counted, f still to come.
 */
export interface WidgetRecord {
  pro: boolean;
  streak: number;
  passes: number;
  perfect: number;
  week: string;
}

const CELL_LETTER = { under: 'u', ranOut: 'r', partly: 'p', none: 'n', future: 'f' } as const;

export function widgetRecord(view: RecordView, isPro: boolean): WidgetRecord {
  const thisWeek = view.weeks[view.weeks.length - 1];
  const week = (thisWeek?.days ?? []).map((d) => CELL_LETTER[d.cell]).join('').padEnd(7, 'f').slice(0, 7);
  return { pro: isPro, streak: view.streakDays, passes: view.passes, perfect: view.perfectWeeks, week };
}

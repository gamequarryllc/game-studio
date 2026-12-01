// The morning check-in: after the recharge, every app but the essentials stays
// locked until the morning's list is ticked off (or a few sums are solved) in
// Plainlimit. The owner, 2026-11-27, on habits worth targeting: "grabbing the
// phone right on waking". Built for 1.1's polish (2026-12-01).
//
// How it sits beside the rest (NOTES.md has the long form):
// - It starts at the recharge, when the battery is always full, so it never
//   overlaps the empty battery's lock. iOS has no "phone picked up" event: the
//   phone puts it up at the recharge time, or the first time the phone is used
//   after it.
// - It uses the same lock as the empty battery (everything but the essentials),
//   with its own screen. Second thought keeps its list and asks first again once
//   the morning is done.
// - It starts with the first recharge after it is switched on: switched on at
//   2 PM, the first morning is the next one.
// - The ready-made items are free; words of one's own are Pro (the owner,
//   2026-11-27: "preset items free, custom items Pro").

import type { DayState } from './types';

/** What finishes the morning: ticking the list, or solving a few sums. */
export type MorningTask = 'list' | 'sums';

export interface Morning {
  on: boolean;
  /** When it was last switched on (ISO time). The first morning is the first battery that starts after this. */
  since?: string;
  task: MorningTask;
  /** The list, in order: ready-made items and the person's own. At most `MORNING_MOST`. */
  items: string[];
  /** Switched off, but on until the next recharge, as Second thought (askFirst.ts): today's lock can't be switched away. */
  offAtRecharge?: true;
}

/** The longest list. */
export const MORNING_MOST = 5;
/** How many sums the sums task asks for. */
export const MORNING_SUMS = 5;
/** The longest item of one's own. */
export const MORNING_ITEM_MAX = 32;

/** The ready-made items, free for everyone. Short, and things done away from the phone. */
export const MORNING_PRESETS: readonly string[] = ['Drink a glass of water', 'Make the bed', 'Get dressed', 'Brush your teeth', 'Shower', 'Eat breakfast', 'Step outside', 'Stretch for a minute'];

export const DEFAULT_MORNING: Morning = { on: false, task: 'list', items: ['Drink a glass of water', 'Make the bed', 'Get dressed'] };

export function isPreset(item: string): boolean {
  return MORNING_PRESETS.includes(item);
}

/** Tidies an item of one's own: one line, no outer spaces, at most `MORNING_ITEM_MAX` characters. */
export function cleanItem(text: string): string {
  return text.replace(/\s+/g, ' ').trim().slice(0, MORNING_ITEM_MAX).trim();
}

/** The list with `item` ticked on or off in the chooser: added at the end while there is room, taken out wherever it is. */
export function toggleItem(items: readonly string[], item: string): string[] {
  if (items.includes(item)) return items.filter((i) => i !== item);
  if (items.length >= MORNING_MOST) return [...items];
  return [...items, item];
}

/** The list with an item of one's own added, once, while there is room. */
export function withOwnItem(items: readonly string[], text: string): string[] {
  const clean = cleanItem(text);
  if (!clean || items.length >= MORNING_MOST || items.some((i) => i.toLowerCase() === clean.toLowerCase())) return [...items];
  return [...items, clean];
}

/**
 * The list as it is asked for: without Pro, only the ready-made items (words
 * of one's own come back with Pro). An empty list asks for the default one,
 * so the morning is never finished by a list of nothing.
 */
export function morningItems(morning: Morning, pro: boolean): string[] {
  const items = pro ? morning.items : morning.items.filter(isPreset);
  return items.length > 0 ? items : [...DEFAULT_MORNING.items];
}

/**
 * Whether the morning lock is up for this battery: switched on before the
 * battery started, and not yet done. Only while counting: with counting off
 * nothing locks.
 */
export function morningDue(morning: Morning | undefined, day: Pick<DayState, 'periodStart' | 'morningDone'>, counting: boolean): boolean {
  if (!counting || !morning?.on || day.morningDone === true || !morning.since) return false;
  const since = Date.parse(morning.since);
  const start = Date.parse(day.periodStart);
  return Number.isFinite(since) && Number.isFinite(start) && start >= since;
}

/**
 * What switching it on or off changes. On notes when, so the first morning is
 * the next one (an off that was waiting is just taken back). Off waits for
 * the next recharge, unless `free` (the day setup finished in, or while an
 * emergency pass runs: changes.ts), so a morning that is waiting can't be
 * switched away.
 */
export function morningSwitch(morning: Morning, on: boolean, now: Date, free = true): Morning {
  const { offAtRecharge: _w, ...rest } = morning;
  if (on) return morning.on ? rest : { ...rest, on: true, since: now.toISOString() };
  if (free || !morning.on) return { ...rest, on: false };
  return { ...rest, offAtRecharge: true };
}

/** Whether the person has it switched on: on, and not switched off for the recharge. */
export function morningChosenOn(morning: Morning | undefined): boolean {
  return morning?.on === true && morning.offAtRecharge !== true;
}

/** What a recharge (or an emergency pass) does to it: an off that was waiting starts. */
export function morningAtRecharge(morning: Morning): Morning {
  if (!morning.offAtRecharge) return morning;
  const { offAtRecharge: _w, ...rest } = morning;
  return { ...rest, on: false };
}

/** A saved copy read back, with anything missing or odd put right. Nothing saved reads as off, with the default list. */
export function repairMorning(raw: unknown): Morning | undefined {
  if (!raw || typeof raw !== 'object') return undefined;
  const r = raw as Record<string, unknown>;
  let items: string[] = [];
  if (Array.isArray(r.items)) {
    for (const item of r.items) if (typeof item === 'string') items = withOwnItem(items, item);
  }
  const since = typeof r.since === 'string' && Number.isFinite(Date.parse(r.since)) ? r.since : undefined;
  const on = r.on === true && since !== undefined;
  return {
    on,
    ...(since ? { since } : {}),
    task: r.task === 'sums' ? 'sums' : 'list',
    items: items.length > 0 ? items : [...DEFAULT_MORNING.items],
    ...(on && r.offAtRecharge === true ? { offAtRecharge: true as const } : {}),
  };
}

/** The words on the morning's lock screen. As on the battery's, the main button is the safe one. */
export function morningShieldCopy(task: MorningTask): { title: string; line: string; primary: string; secondary: string } {
  return {
    title: 'Good morning',
    line: task === 'sums' ? 'Your apps open after a few sums in Plainlimit. Calls, texts and your essentials stay open.' : 'Your apps open once your morning list is done in Plainlimit. Calls, texts and your essentials stay open.',
    primary: 'Close this app',
    secondary: task === 'sums' ? 'Solve the sums' : 'Open my list',
  };
}

/** The notification the lock screen's button sends; tapping it opens the check-in. */
export function morningNotice(task: MorningTask): { title: string; body: string; route: '/morning' } {
  return { title: 'Good morning', body: task === 'sums' ? `Tap to solve ${MORNING_SUMS} sums and open your apps.` : 'Tap to tick off your morning and open your apps.', route: '/morning' };
}

// How Essentials is explained, on its own screen. The person
// ticks only their essentials: those never use up the battery and never lock.
// Everything else does both. (Up to build 89 it was the other way round, one
// list where everything was ticked and the essentials unticked; that put the
// lock on iOS's one-by-one method, which stops at 50 apps. The screen was
// called "What counts" until 1.0.1.)

/** Under the Essentials title. The icons and the count below it say the rest (the owner found a paragraph here wordy, 2026-11-25). */
export const COUNTS_LEAD = 'Never counted. Never locked.';

/**
 * Before the essentials are chosen. Apple's list opens once, and its top line
 * says what to tap. The screen shows this as a short step with pictures;
 * these words are what is read out. (Up to 1.1's first builds the list opened
 * twice: once with everything ticked, so the app had the phone's apps to
 * count by name. The count is now everything, less the essentials.)
 */
export const CHOOSE_HOW = 'Apple’s list opens. Tick only your essential apps, then the check mark at the top right. They are never counted and never locked. Everything else uses your battery.';
/** Before the essentials are chosen, on Today and on their own screen: what holds until then. */
export const EVERYTHING_COUNTS = 'Until you choose, every app uses your battery.';
/** The head of the essentials card, read out. */
export function essentialsLabel(kept: number): string {
  if (kept === 0) return 'Always open: no essentials yet.';
  return `Always open: ${kept === 1 ? '1 essential app' : `${kept} essential apps`}, never counted.`;
}

/** The head of the card for every other app, read out. The app is never told which apps those are, nor how many. */
export const OTHERS_LABEL = 'Everything else uses your battery.';

/**
 * A new essential waits for the next recharge (domain/essentials.ts). Its
 * card on the Essentials screen says when it starts, with the apps' own
 * icons. `day` is "today", "tomorrow" or a weekday (`dayWord`); `recharge`
 * is that recharge's time ("6:00 AM"). In the small hours the recharge is
 * today's, so the card names the time instead of the day.
 */
export function joinsTitle(day: string, recharge: string): string {
  if (day === 'today') return `Joining at ${recharge}`;
  return day === 'tomorrow' ? 'Joining tomorrow' : `Joining on ${day}`;
}

/** Under the icons of that card, beside the essentials' "Never counted": until then these count like any other app. */
export function joinsLine(day: string, recharge: string): string {
  return day === 'today' ? 'Counted until then' : `Counted until ${recharge}`;
}

/** That card, read out. */
export function joinsLabel(joining: number, day: string, recharge: string): string {
  const when = day === 'today' ? `at ${recharge}` : day === 'tomorrow' ? `tomorrow at ${recharge}` : `on ${day} at ${recharge}`;
  return joining === 1 ? `1 app becomes an essential ${when}. It is counted until then.` : `${joining} apps become essentials ${when}. They are counted until then.`;
}

/** Beside the count on Settings' Essentials row while some wait: "14 apps, 2 more tomorrow". */
export function joinsShort(joining: number, day: string, recharge: string): string {
  return `${joining} more ${day === 'today' ? `at ${recharge}` : day === 'tomorrow' ? 'tomorrow' : `on ${day}`}`;
}

/** Said when more essentials were ticked than iOS can keep open: the list is not kept. */
export function tooManyKept(ticked: number, limit: number): string {
  return `That was ${ticked} apps, and iOS can keep at most ${limit} open. Your list wasn’t changed. Tick fewer and try again.`;
}

/** In place of the buttons while the battery is empty. */
export const ESSENTIALS_LOCKED = 'Locked while the battery is empty';

/**
 * The short value beside "Essentials" in Settings and setup. `kept` is how
 * many essentials are ticked, or null when they have not been chosen yet
 * (then everything counts); `known` is false where there is no phone to ask
 * (the preview).
 */
export function essentialsValue(kept: number | null, known = true): string {
  if (!known) return 'Your picks';
  if (kept === null) return 'Not chosen';
  return kept === 0 ? 'None' : kept === 1 ? '1 app' : `${kept} apps`;
}

// Setup's goal screen: why its figures are not the ones in the iPhone's own Screen Time. The owner, on build 175,
// with "Daily average 3:15" there and "5h 39m" in Settings: "It says that's my daily average but that's just
// today's average not the weekly", and of a small grey "Without your essential apps" beside the heading: "What's
// this text for here". The figure was the week's; the essentials were left out of it. The screen now asks the
// question in a line under the chart, and answers it on a tap.

/** The line under the chart: lower once essentials are chosen (they are left out), otherwise only counted differently. */
export function whyAsk(kept: number): string {
  return kept > 0 ? 'Why is this lower than Screen Time?' : 'Why is this different from Screen Time?';
}

/** The head of the answer. */
export function whyTitle(kept: number): string {
  return kept > 0 ? 'Why it’s lower than Screen Time' : 'Why it’s different from Screen Time';
}

/** The answer, a line each: what is counted, where a day starts and ends (`recharge`, as "6:00 AM"), and which days the average is of. */
export function whyLines(kept: number, recharge: string): [string, string, string] {
  return [
    kept > 0 ? 'Your essential apps aren’t counted.' : 'Every app is counted here. The essential apps you pick won’t be.',
    `A day runs ${recharge} to ${recharge}, not midnight to midnight.`,
    'The average is your last 7 full days.',
  ];
}

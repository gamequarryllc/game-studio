// Counting set up again by the phone itself.
//
// iOS 26 sometimes reports checkpoints for nothing: every one it has left,
// hours past the real figure, within a minute (often when the phone is plugged
// in; Apple calls it a known issue). The pace rule keeps such a burst from
// locking or counting (checkpoints.ts, keepsPace). But the phone reports each
// checkpoint once, so after a burst it has nothing left to say: the count
// stands still and the lock never comes. (1 December, build 197: a burst at
// 8:08 PM, an hour after empty with essentials; at 11:04 PM the phone's own
// figure said 3:08 of 3:00 and nothing had locked.)
//
// The cure is to register the day again, which makes the phone report the day
// so far afresh and arms every checkpoint beyond it. The app does that when it
// is opened (store.ts, checkHealth), but a lock that waits for the app to be
// opened is no lock. So the monitor extension, which is what the phone wakes
// for each report, does it too:
//
//   1. A report that cannot be true (`impossible`) asks for it (`askedAt`).
//      Every checkpoint that matters for the lock asks: the day's own, and
//      every rung of each ladder (`rungImpossible`). Up to build 203 only the
//      farthest rungs did (monitorPlan.ts, TRIP_WIRES), since a burst takes
//      them all. But it is not only bursts that are refused. (3 December,
//      build 203: the phone's count ran steadily ahead of the clock, and
//      every rung from the 22nd past the goal on came too soon after a report
//      44 minutes before, the rung that locks among them. The farthest were
//      hours off: nothing asked, nothing locked, and at 11:16 PM the phone's
//      own figure said 4:26 used of 4:15.) A refused report is one the phone
//      will not make again, so none of them may be the end of the matter.
//   2. Between two and three minutes on, when the burst has arrived in full, a timer of its own
//      (`REARM_ACTIVITY`) wakes the extension again. It forgets the burst,
//      works out the guard for the reports to come from what was known before
//      it, notes the registration where the app, the locks and the widget all
//      read it, and registers each of the day's timers again as it stands.
//
// A timer that is registered again reports the end of the stretch it
// replaces, and the day's end is what takes the covers off. (2 December,
// build 199: the app counted again at 12:29:31 AM, and the phone reported the
// day's end at 12:29:32. The app put the covers up again itself, as it always
// has after registering.) Nothing would put them back after the extension, so
// for the timers it has just registered such an end runs nothing
// (`endOfRearm`), and it leaves the day alone in its last ten minutes, where
// the day's real end falls (`dayNearlyOver`).
//
// Registering can bring a burst of its own (that is what the guard is for). A
// report the guard rules out asks as well, so the extension tries again once
// the ten guarded minutes are over, three times a day at most. After that, and
// whenever it cannot do the work, it sends the notice and the app does it when
// it is opened.
//
// This file is the rule. The extension cannot run it, so the library patch
// follows it line for line (patches/, `plainlimitRearmSoon` and
// `plainlimitRearm`), and src/domain/__tests__/rearm.test.ts replays real days
// through it.

import { GUARD_MS, PACE_SLACK_MINUTES, believable, guardFor, judgedFrom, keepsPace, reReportsStart, type Guard, type Mark, type Noted, type Pace } from './checkpoints';
import { SETTLE_MS } from './tally';
import { earliestTrue } from './monitorPlan';

/** The timer that wakes the monitor extension to set counting up again. Names must not contain "_". */
export const REARM_ACTIVITY = 'plrearm';

/**
 * How long after the first impossible report counting is set up again. A
 * burst takes about a minute to arrive (the extension handles its reports one
 * at a time; on 1 December the reports that ask came 9 to 36 seconds into
 * one of 54), and reports of it arriving afterwards would pass for the day
 * being reported afresh. The phone's timers end on a whole minute, so this is
 * between two minutes and three.
 */
export const REARM_WAIT_MS = 3 * 60 * 1000;

/** Reports made up to this long before the first impossible one are taken for the burst's too: its first reports are seldom the ones that ask. */
export const REARM_MARGIN_MS = 2 * 60 * 1000;

/**
 * The most times a day the phone sets counting up again by itself. After
 * that it sends the notice instead, and the app does it when it is opened: a
 * phone that bursts every time it is registered must not be registered for ever.
 */
export const REARMS_A_DAY = 3;

/** How long a request stands: within it, another impossible report asks for nothing more, and the app leaves the counting to the extension. */
export const REARM_STANDS_MS = 20 * 60 * 1000;

/** How long after the day's timers are registered again an end reported for one of them is taken for the registration's, not the day's. On 2 December each came within two seconds. */
export const REARM_ENDS_MS = 2 * 60 * 1000;

/** The same while the registering is still going on: set before the work, in case the phone stops the extension half way, and shortened after it. */
export const REARM_WORK_ENDS_MS = 5 * 60 * 1000;

/** How close to the next recharge the extension leaves the day alone: longer than either stretch above, so an end it lets pass is never the day's own. */
export const REARM_NOT_NEAR_END_MS = 10 * 60 * 1000;

/** Where the extension notes the timers it has just registered again, and until when (`RearmEnds`). */
export const REARM_ENDS_KEY = 'plainlimit_rearm_ends';

/** Where the extension keeps what it has asked for and done (the app reads them for the readout). */
export const REARM_ASKED_KEY = 'plainlimit_rearm_asked';
export const REARM_DONE_KEY = 'plainlimit_rearm_done';
export const REARM_LOG_KEY = 'plainlimit_rearm_log';
/** When the extension last said it could not do the work, and sent the notice (`asks`). */
export const REARM_SAID_KEY = 'plainlimit_rearm_said';

/** A pace rule as the phone keeps it: at least `ms` after the report saved under `key`. */
export interface TripRule {
  key: string;
  ms: number;
}

/**
 * Whether a report for `minutes`, arriving now, cannot be true: sooner than
 * that many minutes into the day (judged from the guard's start while the
 * guard after a registration is open), or sooner after an earlier report than
 * the pace rule allows. Reports saved while the phone was reporting the day
 * afresh (`skipFrom` to `skipTo`) pace nothing.
 */
export function impossible(minutes: number, now: number, dayStart: number, rules: readonly TripRule[], stored: Readonly<Record<string, number>>, skipFrom = 0, skipTo = 0, guard: Guard | null = null): boolean {
  if (now < earliestTrue(judgedFrom(new Date(dayStart), guard, new Date(now)), minutes).getTime()) return true;
  return rules.some(({ key, ms }) => {
    const at = stored[key] ?? 0;
    if (!(at > 0)) return false;
    if (skipTo > skipFrom && at >= skipFrom && at <= skipTo) return false;
    return at < now && now < at + ms;
  });
}

/**
 * The same for a rung, which carries no rules of its own (they would be most
 * of a megabyte): it is paced against today's reports of its own timer, as
 * the phone keeps them in one list (screenTime.ts, `tally`; the library
 * patch, `plainlimitOutOfPace`). Not in the settling after a registration:
 * the phone reports the day afresh then, in no order, and a rung can come
 * before the reports it would be paced against have their new times. The
 * guard judges those.
 */
export function rungImpossible(minutes: number, now: number, dayStart: number, earlier: readonly Mark[], registeredAt: number, reReportsFrom: number, guard: Guard | null = null): boolean {
  if (now < earliestTrue(judgedFrom(new Date(dayStart), guard, new Date(now)), minutes).getTime()) return true;
  if (registeredAt > 0 && now >= registeredAt && now <= registeredAt + SETTLE_MS) return false;
  return !keepsPace(minutes, now, earlier, registeredAt, PACE_SLACK_MINUTES, reReportsFrom);
}

/**
 * Whether an impossible report at `now` asks for anything: not while an
 * earlier request stands. Nor once the extension has said today that it
 * cannot do the work (`saidAt`: three times done already, or no way to do
 * it) and the app has not registered the day since: every refused rung asks,
 * and the notice that brings the person to the app must not come with each.
 */
export function asks(now: number, askedAt: number, saidAt = 0, registeredAt = 0, dayStart = 0): boolean {
  if (askedAt > 0 && now >= askedAt && now - askedAt < REARM_STANDS_MS) return false;
  return !(saidAt > registeredAt && saidAt <= now && saidAt >= dayStart);
}

/**
 * When to set counting up again after an impossible report at `now`: three
 * minutes on at most, and never within the ten minutes after a registration plus one,
 * when the phone is known to send false reports and another registration
 * would only bring more.
 */
export function rearmAt(now: number, registeredAt: number): number {
  return Math.max(now + REARM_WAIT_MS, registeredAt > 0 ? registeredAt + GUARD_MS + 60_000 : 0);
}

/** A checkpoint of the day's plan as the phone keeps it: where its report's time is saved, and the minutes it stands for. */
export interface RearmMark {
  key: string;
  minutes: number;
  /** One of the essentials' own rungs. */
  kept?: boolean;
}

export interface RearmInput {
  /** When counting is set up again. */
  now: number;
  /** When the first impossible report came. */
  askedAt: number;
  dayStart: number;
  /** As saved by the registration before this one. */
  registeredAt: number;
  reReportsFrom: number;
  guard: Guard | null;
  /** The last figure noted (`Noted`): by the app while it was open, or here the time before. */
  noted: Noted | null;
  marks: readonly RearmMark[];
  /** The time each report was saved, by its key. */
  stored: Readonly<Record<string, number>>;
}

export interface Rearmed {
  /** The reports to forget: everything saved since just before the first impossible one. What was really reached is reported again. */
  forget: string[];
  /** The figure to note, when the burst came on a settled count; null leaves the one noted before. */
  note: Noted | null;
  /** The guard for the reports the registration brings, from what was known before the burst. */
  guard: Guard | null;
  registeredAt: number;
  reReportsFrom: number;
}

/**
 * What setting counting up again writes. The guard is worked out as the app
 * works it out when it is open (`noteKnown`, `mostByNow`, `guardFor`): just
 * before the burst, the everything timer had counted less than its next
 * checkpoint not yet reported, give or take twenty minutes for a slow phone.
 *
 * Not when the burst came within the ten minutes after a registration: the
 * phone was still reporting the day afresh then, and "not reported yet" did
 * not mean "not reached yet". The figure noted before that registration
 * guards this one too.
 */
export function rearm(input: RearmInput): Rearmed {
  const { now, dayStart, marks, stored } = input;
  const cutoff = input.askedAt - REARM_MARGIN_MS;
  const at = (mark: RearmMark) => stored[mark.key] ?? 0;
  const forget = marks.filter((mark) => at(mark) >= cutoff).map((mark) => mark.key);
  const everything = marks.filter((mark) => mark.kept !== true);
  // What the everything timer had counted before the burst: its highest report that can be true, as the app reads them (reports.ts, readDay).
  const before = everything.filter((mark) => at(mark) >= dayStart && at(mark) < cutoff);
  const pace: Pace = { earlier: before.map((mark) => ({ minutes: mark.minutes, at: at(mark) })), registeredAt: input.registeredAt, reReportsFrom: input.reReportsFrom };
  const counted = before
    .filter((mark) => believable({ id: mark.key, minutes: mark.minutes, effect: 'tick' }, new Date(dayStart), input.guard, new Date(at(mark)), pace))
    .reduce((most, mark) => Math.max(most, mark.minutes), 0);
  const next = everything.map((mark) => mark.minutes).filter((minutes) => minutes > counted).sort((a, b) => a - b)[0];
  const settled = cutoff >= dayStart && !(input.registeredAt > 0 && cutoff - input.registeredAt < GUARD_MS);
  const note: Noted | null = settled && next !== undefined ? { at: cutoff, most: next + PACE_SLACK_MINUTES } : null;
  return { forget, note, guard: guardFor(note ?? input.noted, now, new Date(dayStart)), registeredAt: now, reReportsFrom: reReportsStart(now, dayStart, input.reReportsFrom, input.registeredAt) };
}

/** The timers the extension has just registered again, and until when an end reported for one of them is the registration's. */
export interface RearmEnds {
  until: number;
  names: readonly string[];
}

/**
 * Whether the end the phone reports for `activity` comes from the extension
 * registering it again, not from the day ending: then none of what the day's
 * end does may run (the covers would come off, with nothing to put them back).
 */
export function endOfRearm(activity: string, now: number, ends: RearmEnds | null): boolean {
  return ends !== null && now <= ends.until && ends.names.includes(activity);
}

/** Whether the day is too near its end to be set up again: the next recharge arms every checkpoint anyway. */
export function dayNearlyOver(now: number, nextRecharge: number): boolean {
  return nextRecharge - now <= REARM_NOT_NEAR_END_MS;
}

/** What the extension leaves when it has set counting up again, for the app (screenTime.ts, health) and the readout. */
export interface RearmDone {
  /** The day it was done on (its start), and how many times that day. */
  day: number;
  count: number;
  at: number;
  /** How many of the day's timers would not register: that part of the day is unarmed until the app counts again. */
  failed: number;
}

/** How long the extension has to finish before timers it has not registered count as failed: it writes them all down as failed first, in case the phone stops it half way. */
export const REARM_WORK_MS = 30_000;

/**
 * Whether the app has to count again after the extension did: one of the
 * day's timers would not register, and the app has not registered the day
 * since.
 */
export function rearmFellShort(done: RearmDone | null, registeredAt: number, now: number): boolean {
  return done !== null && done.failed > 0 && done.at >= registeredAt && now - done.at > REARM_WORK_MS;
}

/**
 * Whether the app leaves counting to the extension for now: a request stands
 * and its timer is not a minute overdue. Past that the timer has not woken
 * the extension, and the app counts again itself.
 */
export function rearmPending(askedAt: number, registeredAt: number, now: number): boolean {
  return askedAt > 0 && askedAt <= now && registeredAt <= askedAt && now < rearmAt(askedAt, registeredAt) + 60_000;
}

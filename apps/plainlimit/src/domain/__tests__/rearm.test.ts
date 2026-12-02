import { GUARD_MS, checkpointsFor, minuteTicksFor, paceRules, roundName, type Guard } from '../checkpoints';
import { ACTIVITY, KEPT_ACTIVITIES, OVER_ACTIVITIES, TICKS_ACTIVITY, WIDGET_PLAN_KEY, tripWires } from '../monitorPlan';
import {
  REARM_ACTIVITY,
  REARM_ASKED_KEY,
  REARM_DONE_KEY,
  REARM_ENDS_KEY,
  REARM_ENDS_MS,
  REARM_LOG_KEY,
  REARM_MARGIN_MS,
  REARM_NOT_NEAR_END_MS,
  REARM_WORK_ENDS_MS,
  REARM_STANDS_MS,
  REARM_WAIT_MS,
  REARM_WORK_MS,
  REARMS_A_DAY,
  asks,
  dayNearlyOver,
  endOfRearm,
  impossible,
  rearm,
  rearmAt,
  rearmFellShort,
  rearmPending,
  type RearmMark,
  type TripRule,
} from '../rearm';
import { countDay, doubtful, type Report } from '../reports';
import { SETTLE_MS, keptRungs, overRungs } from '../tally';
import { december1 } from '../__fixtures__/december1';

const GOAL = 180;
const named = (id: string) => roundName(id, 'r');
const everything = [...checkpointsFor(GOAL), ...minuteTicksFor(GOAL), ...overRungs(GOAL)];
/** The day's checkpoints as the phone keeps them (the widget's plan): here each one's report is kept under its own name. */
const marks: RearmMark[] = [...everything.map((c) => ({ key: named(c.id), minutes: c.minutes })), ...keptRungs().map((k) => ({ key: named(k.id), minutes: k.minutes, kept: true }))];
const storedOf = (reports: readonly Report[]): Record<string, number> => Object.fromEntries(reports.map((r) => [r.name, r.at]));
const reportsOf = (stored: Record<string, number>): Report[] => Object.entries(stored).map(([name, at]) => ({ name, at }));
/** The rules a farthest rung past the goal carries: paced against the day's start and every checkpoint of the everything timer (screenTime.ts, writeCheckpointActions). */
const wireRules = (minutes: number): TripRule[] =>
  paceRules(minutes, [{ name: 'start', minutes: 0 }, ...everything.map((c) => ({ name: named(c.id), minutes: c.minutes }))]).map((r) => ({ key: r.name, ms: r.ms }));
/** The phone reporting the day so far afresh after a registration: every checkpoint up to these figures, within half a minute. */
const afresh = (at: number, everythingUpTo: number, keptUpTo: number): Report[] =>
  [...everything.filter((c) => c.minutes <= everythingUpTo), ...keptRungs().filter((k) => k.minutes <= keptUpTo)].map((c, i) => ({ name: named(c.id), at: at + 5000 + (i % 30) * 1000 }));

describe('1 December: the phone sets counting up again by itself', () => {
  const day = december1();
  const { clock, dayStart, registeredAt } = day;
  const beforeBurst = { start: clock(6, 9, 4), ...storedOf(day.real) };
  // The first of the farthest rungs came at 8:08:26 PM.
  const askedAt = clock(20, 8, 26);
  // The timer ends on a whole minute: 8:11 PM.
  const again = clock(20, 11);
  const all = { ...beforeBurst, ...storedOf(day.burst), ...storedOf(day.wires) };
  const first = rearm({ now: again, askedAt, dayStart, registeredAt, reReportsFrom: 0, guard: null, noted: null, marks, stored: all });

  it('the farthest rungs past the goal cannot be true at 8:08 PM, and the first of them asks, once', () => {
    expect(tripWires(overRungs(GOAL)).map((x) => x.id)).toEqual(['x600', 'x660', 'x720']);
    for (const wire of day.wires) {
      const minutes = everything.find((c) => named(c.id) === wire.name)?.minutes ?? 0;
      expect(impossible(minutes, wire.at, dayStart, wireRules(minutes), beforeBurst, registeredAt, registeredAt + GUARD_MS)).toBe(true);
    }
    expect(asks(askedAt, 0)).toBe(true);
    // The rest of the burst asks for nothing more.
    expect(asks(clock(20, 8, 42), askedAt)).toBe(false);
    expect(asks(clock(20, 8, 53), askedAt)).toBe(false);
    // Three minutes on at most, which the phone's timer makes 8:11 PM: the burst's last report came at 8:09:11.
    expect(rearmAt(askedAt, registeredAt)).toBe(askedAt + REARM_WAIT_MS);
    expect(rearmAt(askedAt, registeredAt)).toBeGreaterThanOrEqual(again);
    expect(again - Math.max(...day.burst.map((r) => r.at), ...day.wires.map((r) => r.at))).toBeGreaterThan(60_000);
  });

  it('a burst on a day with hardly any use is caught by its own lower rungs', () => {
    // Ten minutes used by 9 PM, then every rung at once: by the clock alone, 13 hours of everything could be true by then.
    const light = { start: clock(6, 0, 5), [named('m10')]: clock(20, 50) };
    expect(impossible(GOAL + 600, clock(21, 0, 9), dayStart, [{ key: 'start', ms: (GOAL + 600 - 20) * 60000 }], light, registeredAt, registeredAt + GUARD_MS)).toBe(false);
    expect(impossible(GOAL + 600, clock(21, 0, 9), dayStart, wireRules(GOAL + 600), light, registeredAt, registeredAt + GUARD_MS)).toBe(true);
    // And with nothing true reported at all that day, by the rungs the burst brought before it.
    const bare = { start: clock(6, 0, 5), [named('x27')]: clock(21, 0, 1) };
    expect(impossible(GOAL + 600, clock(21, 0, 9), dayStart, wireRules(GOAL + 600), bare, registeredAt, registeredAt + GUARD_MS)).toBe(true);
  });

  it('a rung really reached asks for nothing', () => {
    // A day on the phone from 6 AM, the goal passed at 9:30 AM, 13 hours of everything by 7:35 PM.
    const heavy = { start: clock(6, 0, 5), ...Object.fromEntries(checkpointsFor(GOAL).map((c) => [named(c.id), clock(6, 0) + (c.minutes + 30) * 60000])) };
    expect(impossible(780, clock(19, 35), dayStart, wireRules(780), heavy, registeredAt, registeredAt + GUARD_MS)).toBe(false);
    // The day's own checkpoints ask too (without essentials there are no rungs): empty really came at 7:48 PM.
    const rules = paceRules(GOAL, everything.map((c) => ({ name: named(c.id), minutes: c.minutes }))).map((r) => ({ key: r.name, ms: r.ms }));
    expect(impossible(GOAL, clock(19, 48, 58), dayStart, rules, beforeBurst, registeredAt, registeredAt + GUARD_MS)).toBe(false);
    // Had it come with the first cell, it would have asked.
    expect(impossible(GOAL, clock(10, 37), dayStart, rules, beforeBurst, registeredAt, registeredAt + GUARD_MS)).toBe(true);
    // And before its minutes into the day, whatever the reports before it.
    expect(impossible(GOAL, clock(8, 30), dayStart, [], {})).toBe(true);
  });

  it('at 8:11 PM it forgets the burst and guards the reports to come by what was known at 8:06 PM', () => {
    const forgotten = new Set(first.forget);
    for (const r of [...day.burst, ...day.wires]) expect(forgotten.has(r.name)).toBe(true);
    // Everything from two minutes before the request goes, real or not: what was really reached is reported again.
    expect(forgotten.has(named('k44'))).toBe(true);
    expect(forgotten.size).toBe(day.burst.length + day.wires.length + 1);
    // The everything timer had counted 3:04 (the fourth rung past the goal, at 8:06:09 PM): at most 3:05 and twenty minutes by 8:06:26.
    expect(first.note).toEqual({ at: askedAt - REARM_MARGIN_MS, most: 205 });
    expect(first.guard).toEqual({ from: clock(16, 41, 26), opens: again, closes: again + GUARD_MS });
    expect(first.registeredAt).toBe(again);
    // The day's first registration today: the one before was the night before.
    expect(first.reReportsFrom).toBe(again);
  });

  /** The phone's reports after the first time, with the day so far reported afresh. */
  const afterFirst = (() => {
    const kept = Object.fromEntries(Object.entries(all).filter(([name]) => !first.forget.includes(name)));
    // 3:05 of everything and 44 minutes of essentials by then.
    return { ...kept, ...storedOf(afresh(again, 185, 44)) };
  })();
  const read = (stored: Record<string, number>, guard: Guard | null, now: number, at = first.registeredAt, from = first.reReportsFrom) => ({ reports: reportsOf(stored), goalMinutes: GOAL, dayStart, rounds: day.rounds, guard, now, registeredAt: at, reReportsFrom: from });

  it('the day reported afresh counts as it did before the burst, and nothing is doubted', () => {
    const before = countDay({ reports: day.real, goalMinutes: GOAL, dayStart, rounds: day.rounds, guard: null, now: clock(20, 7), registeredAt });
    expect(before).toBe(140);
    expect(countDay(read(afterFirst, first.guard, again + SETTLE_MS + 2000))).toBe(before);
    expect(doubtful(reportsOf(afterFirst), GOAL, 'r', new Date(dayStart), first.guard, first.registeredAt, first.reReportsFrom)).toEqual([]);
    // None of the reports made afresh asks again: empty, at 8:11 PM, can be true.
    const rules = paceRules(GOAL, everything.map((c) => ({ name: named(c.id), minutes: c.minutes }))).map((r) => ({ key: r.name, ms: r.ms }));
    expect(impossible(GOAL, again + 6000, dayStart, rules, afterFirst, first.reReportsFrom, first.registeredAt + GUARD_MS, first.guard)).toBe(false);
  });

  it('the rest of the evening counts, and the battery empties (that night it stood still, and nothing locked)', () => {
    // By 11:04 PM the phone's own figure was 3:08 used and 1:15 of essentials: 4:23 of everything.
    const evening: Report[] = [
      ...overRungs(GOAL).filter((x) => x.minutes > 185 && x.minutes <= 263).map((x) => ({ name: named(x.id), at: again + (x.minutes - 185) * 2.2 * 60000 })),
      ...keptRungs().filter((k) => k.minutes > 44 && k.minutes <= 75).map((k) => ({ name: named(k.id), at: again + (k.minutes - 44) * 5.5 * 60000 })),
    ];
    const stored = { ...afterFirst, ...storedOf(evening) };
    expect(countDay(read(stored, first.guard, clock(23, 4)))).toBe(GOAL);
    expect(doubtful(reportsOf(stored), GOAL, 'r', new Date(dayStart), first.guard, first.registeredAt, first.reReportsFrom)).toEqual([]);
    // The farthest rungs are armed again and say nothing until they are true.
    expect(Object.keys(stored)).not.toContain(named('x720'));
  });

  it('a burst that comes with the registration asks again, for when the ten guarded minutes are over, and the same figure guards', () => {
    const second = clock(20, 11, 20);
    // The rung for 13 hours of everything, 14 hours into the day, paced against reports made afresh, which pace nothing: only the guard rules it out.
    expect(impossible(GOAL + 600, second, dayStart, wireRules(GOAL + 600), afterFirst, first.reReportsFrom, first.registeredAt + GUARD_MS, null)).toBe(false);
    expect(impossible(GOAL + 600, second, dayStart, wireRules(GOAL + 600), afterFirst, first.reReportsFrom, first.registeredAt + GUARD_MS, first.guard)).toBe(true);
    // The first request was forgotten when it was acted on.
    expect(asks(second, 0)).toBe(true);
    const due = rearmAt(second, first.registeredAt);
    expect(due).toBe(again + GUARD_MS + 60_000);
    const stored = { ...afterFirst, [named('x600')]: second, [named('x300')]: second + 1000, [named('k360')]: second + 1000 };
    const next = rearm({ now: due, askedAt: second, dayStart, registeredAt: first.registeredAt, reReportsFrom: first.reReportsFrom, guard: first.guard, noted: first.note, marks, stored });
    // The phone was still reporting the day afresh: nothing new is noted, and everything since the registration is asked for again.
    expect(next.note).toBeNull();
    expect(next.guard).toEqual({ from: clock(16, 41, 26), opens: due, closes: due + GUARD_MS });
    for (const name of [named('x600'), named('x300'), named('k360'), named('empty'), named('x5'), named('k44')]) expect(next.forget).toContain(name);
    // Today's re-reporting began with the first of the two.
    expect(next.reReportsFrom).toBe(again);
    // With nothing noted at all there is no guard, as when the app registers the day.
    expect(rearm({ now: due, askedAt: second, dayStart, registeredAt: first.registeredAt, reReportsFrom: first.reReportsFrom, guard: null, noted: null, marks, stored }).guard).toBeNull();
  });

  it('a false report left from earlier in the day does not loosen the guard', () => {
    // A rung for 8 hours of everything, saved at 2 PM by a burst that asked for nothing: it is not what was counted before this one.
    const stored = { ...all, [named('x300')]: clock(14, 0) };
    const out = rearm({ now: again, askedAt, dayStart, registeredAt, reReportsFrom: 0, guard: null, noted: null, marks, stored });
    expect(out.note).toEqual(first.note);
    expect(out.guard).toEqual(first.guard);
  });
});

describe('the app and the extension take turns', () => {
  const asked = new Date(2026, 11, 1, 20, 8, 26).getTime();
  const registered = new Date(2026, 10, 30, 0, 21, 18).getTime();

  it('while a request stands the app leaves counting to the extension, but not for long', () => {
    expect(rearmPending(0, registered, asked)).toBe(false);
    expect(rearmPending(asked, registered, asked + 1000)).toBe(true);
    expect(rearmPending(asked, registered, asked + REARM_WAIT_MS + 59_000)).toBe(true);
    // A minute overdue: the timer has not woken the extension, and the app counts again itself.
    expect(rearmPending(asked, registered, asked + REARM_WAIT_MS + 61_000)).toBe(false);
    // The app registered the day since: the extension will leave it alone.
    expect(rearmPending(asked, asked + 30_000, asked + 40_000)).toBe(false);
    // Asked in the ten minutes after a registration: due a minute after they are over.
    expect(rearmPending(asked, asked - 60_000, asked + 9 * 60_000)).toBe(true);
    expect(rearmAt(asked, asked - 60_000)).toBe(asked + GUARD_MS);
  });

  it('a request stands for twenty minutes, in case the timer never comes', () => {
    expect(asks(asked + REARM_STANDS_MS - 1000, asked)).toBe(false);
    expect(asks(asked + REARM_STANDS_MS, asked)).toBe(true);
  });

  it('when a timer would not register, the app counts again once it has registered nothing since', () => {
    const at = asked + REARM_WAIT_MS;
    expect(rearmFellShort(null, registered, at)).toBe(false);
    expect(rearmFellShort({ day: 0, count: 1, at, failed: 0 }, at, at + 3_600_000)).toBe(false);
    // Written down as failed before the work: not taken for a failure while the work may still be going on.
    expect(rearmFellShort({ day: 0, count: 1, at, failed: 6 }, at, at + 5000)).toBe(false);
    expect(rearmFellShort({ day: 0, count: 1, at, failed: 6 }, at, at + REARM_WORK_MS + 1000)).toBe(true);
    expect(rearmFellShort({ day: 0, count: 1, at, failed: 1 }, at + 120_000, at + 180_000)).toBe(false);
  });
});

// The project has no Node type definitions; these two are all the test needs.
declare const require: (name: string) => { readFileSync(file: string, encoding: string): string; join(...parts: string[]): string };
declare const __dirname: string;

describe('whatever is covered stays covered (2 December, build 199: registering the day again made the phone report its end a second later)', () => {
  const again = new Date(2026, 11, 2, 20, 11).getTime();
  const day = [...KEPT_ACTIVITIES, ACTIVITY, TICKS_ACTIVITY, ...OVER_ACTIVITIES];

  it('the end reported for a timer the extension has just registered runs nothing', () => {
    // While the work goes on, and for two minutes after it.
    const working = { until: again + REARM_WORK_ENDS_MS, names: day };
    expect(endOfRearm(ACTIVITY, again + 1000, working)).toBe(true);
    const done = { until: again + 4000 + REARM_ENDS_MS, names: day };
    for (const name of day) expect(endOfRearm(name, again + 5000, done)).toBe(true);
    // Its own timer's end is what does the work, and stops that timer: never held back.
    expect(endOfRearm(REARM_ACTIVITY, again + 1000, done)).toBe(false);
    // Nor an end at any other time, the day's own above all.
    expect(endOfRearm(ACTIVITY, again + 4000 + REARM_ENDS_MS + 1000, done)).toBe(false);
    expect(endOfRearm(ACTIVITY, again, null)).toBe(false);
  });

  it('the day is left alone in its last ten minutes, so the end let pass is never the day\'s own', () => {
    const recharge = new Date(2026, 11, 3, 6, 0).getTime();
    expect(dayNearlyOver(new Date(2026, 11, 3, 5, 49).getTime(), recharge)).toBe(false);
    expect(dayNearlyOver(new Date(2026, 11, 3, 5, 50).getTime(), recharge)).toBe(true);
    expect(dayNearlyOver(new Date(2026, 11, 3, 5, 58, 30).getTime(), recharge)).toBe(true);
    // The day's timers end a minute before the recharge: both stretches are over before that.
    expect(REARM_NOT_NEAR_END_MS).toBeGreaterThan(REARM_WORK_ENDS_MS + 60_000);
    expect(REARM_WORK_ENDS_MS).toBeGreaterThanOrEqual(REARM_ENDS_MS);
  });
});

describe('the extension follows the same rule (the library patch)', () => {
  const read = (file: string) => require('fs').readFileSync(require('path').join(__dirname, '../../..', file), 'utf8');
  const patch = read('patches/react-native-device-activity+0.6.1.patch');
  const swift = (ms: number) => `${ms.toLocaleString('en-US').replace(/,/g, '_')}.0`;

  it('with the same times, names and limits', () => {
    expect(patch).toContain(`let plainlimitRearmWaitMs = ${swift(REARM_WAIT_MS)}`);
    expect(patch).toContain(`let plainlimitRearmMarginMs = ${swift(REARM_MARGIN_MS)}`);
    expect(patch).toContain(`let plainlimitRearmStandsMs = ${swift(REARM_STANDS_MS)}`);
    expect(patch).toContain(`let plainlimitRearmsADay = ${REARMS_A_DAY}`);
    expect(patch).toContain(`let plainlimitRearmActivity = "${REARM_ACTIVITY}"`);
    expect(patch).toContain(`let plainlimitGuardMs = ${swift(GUARD_MS)}`);
    expect(patch).toContain(`let plainlimitRearmEndsMs = ${swift(REARM_ENDS_MS)}`);
    expect(patch).toContain(`let plainlimitRearmWorkEndsMs = ${swift(REARM_WORK_ENDS_MS)}`);
    expect(patch).toContain(`let plainlimitRearmNotNearEndMs = ${swift(REARM_NOT_NEAR_END_MS)}`);
    expect(patch).toContain(`"${REARM_ENDS_KEY}"`);
    for (const key of [REARM_ASKED_KEY, REARM_DONE_KEY, REARM_LOG_KEY, WIDGET_PLAN_KEY, 'plainlimit_known', 'plainlimit_guard', 'plainlimit_registered_at', 'plainlimit_rereports_from', 'plainlimit_tally']) expect(patch).toContain(`"${key}"`);
    // The timer's name is its own, and has no "_" (the library splits its saved keys on it).
    expect(REARM_ACTIVITY).not.toContain('_');
    expect([ACTIVITY, TICKS_ACTIVITY, ...KEPT_ACTIVITIES, ...OVER_ACTIVITIES]).not.toContain(REARM_ACTIVITY);
  });

  it('and reads what the app writes with each action', () => {
    const app = read('src/platform/screenTime.ts');
    for (const part of ["type: 'plainlimitRearmSoon'", "type: 'plainlimitRearm'", 'trip: { minutes,', 'guardMinutes: event.minutes', 'activities: REARM_ORDER', 'tripWires(plan.over)', 'tripWires(plan.kept)']) expect(app).toContain(part);
    for (const part of ['type == "plainlimitRearmSoon"', 'type == "plainlimitRearm"', 'action["trip"]', 'action["guardMinutes"]', 'action["activities"]', 'action["notice"]', 'trip["minutes"]', 'func plainlimitImpossible(', 'func plainlimitGuarded(', 'func plainlimitRearmSoon(', 'func plainlimitRearm(']) {
      expect(patch).toContain(part);
    }
    // It registers over the timer that stands and never stops one.
    const body = patch.slice(patch.indexOf('func plainlimitRearm(action'), patch.indexOf('let plainlimitSettleMs'));
    expect(body).toContain('try center.startMonitoring(activity, during: schedule, events: again)');
    expect(body).not.toContain('stopMonitoring');
    // The end the phone reports for each timer replaced runs nothing: checked before anything else an action could do, and noted before any timer is registered.
    const run = patch.slice(patch.indexOf('let type = action["type"] as? String'), patch.indexOf('if type == "plainlimitRearmSoon"'));
    expect(run.indexOf('if plainlimitEndOfRearm(triggeredBy: triggeredBy) {')).toBeGreaterThan(-1);
    expect(run.indexOf('if plainlimitEndOfRearm(triggeredBy: triggeredBy) {')).toBeLessThan(run.indexOf('action["pace"]'));
    expect(body.indexOf('forKey: "plainlimit_rearm_ends")')).toBeGreaterThan(-1);
    expect(body.indexOf('forKey: "plainlimit_rearm_ends")')).toBeLessThan(body.indexOf('try center.startMonitoring'));
    expect(body.indexOf('the day is nearly over')).toBeLessThan(body.indexOf('try center.startMonitoring'));
    // Without essentials, what belongs before empty does not run once empty is in: the day comes afresh in no order after a registration.
    expect(app).toContain('unlessReported: emptyKey');
    expect(run).toContain('if let keys = action["unlessReported"] as? [String], plainlimitReportedToday(keys: keys) {');
    expect(patch).toContain('func plainlimitReportedToday(keys: [String]) -> Bool {');
    // What the day's end does is still written for the day's own timer alone, which is among those the extension registers.
    expect(app).toContain("DeviceActivity.configureActions({ activityName: plan.activity, callbackName: 'intervalDidEnd', actions: [...UNCOVER,");
    // The burst is forgotten and the registration noted before any timer is registered, so nothing reported afresh is forgotten with it.
    expect(body.indexOf('userDefaults?.removeObject(forKey: mark.key)')).toBeLessThan(body.indexOf('try center.startMonitoring'));
    expect(body.indexOf('forKey: "plainlimit_registered_at")')).toBeLessThan(body.indexOf('try center.startMonitoring'));
    // The patched library is what the build compiles (plugins/withTargets.js copies it by this stamp).
    expect(read('plugins/withTargets.js')).toContain('patch 15');
  });
});

// 3 December, build 203: the phone's count ran steadily ahead of the clock,
// the pace rule refused every report from 10:11:40 PM on, the rung that locks
// among them, and nothing asked for counting to be set up again. The owner:
// "I see it didn't lock again." This replays that evening from the test
// build's readout (__fixtures__/december3.ts) through the rules as they are
// now, and holds the phone's own code to them by its text.

import { GUARD_MS, PACE_SHARE, PACE_SLACK_MINUTES, catchUpMinutes, checkpointsFor, guardFor, keepsPace, minuteTicksFor, paceGap, paceRules, roundName } from '../checkpoints';
import { REARM_MARGIN_MS, REARM_SAID_KEY, REARM_WAIT_MS, asks, rearm, rearmAt, rungImpossible, type RearmMark } from '../rearm';
import { countDay, doubtful, everythingCounted, keptCounted, keptMarksOf, marksOf, refusedSummary, type Report } from '../reports';
import { SETTLE_MS, keptRungs, overRungs } from '../tally';
import { december1 } from '../__fixtures__/december1';
import { december3 } from '../__fixtures__/december3';

declare const require: (name: string) => { readFileSync(file: string, encoding: string): string; join(...parts: string[]): string };
declare const __dirname: string;

const minute = 60_000;
const day = december3();
const { clock, dayStart, goal, registeredAt } = day;
const start = new Date(dayStart);
const named = (id: string) => roundName(id, 'r');
const everything = [...checkpointsFor(goal), ...minuteTicksFor(goal), ...overRungs(goal)];
const minutesOf = (id: string) => everything.find((c) => c.id === id)?.minutes ?? keptRungs().find((c) => c.id === id)?.minutes ?? 0;
const read = (reports: readonly Report[], now: number, guard = null as ReturnType<typeof guardFor>, at = registeredAt, from = registeredAt) => ({ reports, goalMinutes: goal, dayStart, rounds: day.rounds, guard, now, registeredAt: at, reReportsFrom: from });
/** The pace rule as it stood up to build 203: twenty minutes' room against every earlier report, and no more. */
const keptPaceBefore = (minutes: number, at: number, earlier: { minutes: number; at: number }[]) => earlier.every((m) => m.at >= at || m.minutes >= minutes || m.at <= registeredAt + GUARD_MS || at >= m.at + (minutes - m.minutes - PACE_SLACK_MINUTES) * minute);

describe('3 December: what the readout showed at 11:16 PM', () => {
  it('the day counted as it read: 276 minutes of everything, 84 of essentials, 3:14 used of 4:15', () => {
    const now = clock(23, 16);
    expect(everythingCounted(read(day.reports, now))).toBe(276);
    expect(keptCounted(read(day.reports, now))).toBe(84);
    expect(countDay(read(day.reports, now))).toBe(194);
    expect(doubtful(day.reports, goal, 'r', start, null, registeredAt, registeredAt)).toEqual([]);
  });

  it('the count had run ahead of the clock for three quarters of an hour: 63 minutes in 44, one report after another', () => {
    const fifth = day.real.find((r) => r.name === named('cell-5'))?.at ?? 0;
    const last = day.real.find((r) => r.name === named('x21'))?.at ?? 0;
    expect(minutesOf('x21') - minutesOf('cell-5')).toBe(63.5);
    expect((last - fifth) / minute).toBeLessThan(44);
    // Nothing like a burst: from empty on, never two reports in the same second, and the 21 rungs took 18 minutes.
    const rungs = day.real.filter((r) => /^x\d+~/.test(r.name)).map((r) => r.at).sort((a, b) => a - b);
    expect(rungs).toHaveLength(21);
    expect(Math.min(...rungs.slice(1).map((at, i) => at - rungs[i]))).toBeGreaterThanOrEqual(1000);
    expect((rungs[20] - rungs[0]) / minute).toBeGreaterThan(16);
  });

  it('by the rule as it stood, the next rung at 10:11:40 PM was 32 seconds too soon after the report at 9:27, and every one after it was too', () => {
    const marks = marksOf(day.reports, goal, 'r', dayStart);
    const next = clock(22, 11, 40);
    expect(keptPaceBefore(minutesOf('x21'), clock(22, 11, 36), marks)).toBe(true);
    expect(keptPaceBefore(minutesOf('x22'), next, marks)).toBe(false);
    expect(keptPaceBefore(minutesOf('x22'), next + 33_000, marks)).toBe(true);
    // The rung that locks: 86 past the goal, as the essentials stood at 84. With the phone in use it came about 10:52 PM,
    // and by that rule could not be true before 11:16:12 PM. The phone reports a rung once.
    const lock = minutesOf('x86');
    expect(lock).toBe(goal + 86);
    expect(keptPaceBefore(lock, clock(23, 16, 11), marks)).toBe(false);
    expect(keptPaceBefore(lock, clock(23, 16, 12), marks)).toBe(true);
    for (const r of day.evening) expect(keptPaceBefore(minutesOf(r.name.split('~')[0]), r.at, marks)).toBe(false);
  });
});

describe('3 December: with the rule as it is now', () => {
  const all = [...day.reports, ...day.evening];

  it('a steady count up to one and two thirds of the clock keeps pace', () => {
    expect(PACE_SHARE).toBe(0.6);
    // Up to fifty minutes apart, as before: all but twenty of them must pass.
    expect(paceGap(30)).toBe(10);
    expect(paceGap(50)).toBe(30);
    // Beyond, three fifths of them.
    expect(paceGap(100)).toBe(60);
    expect(paceGap(63.5)).toBeCloseTo(38.1);
    const marks = marksOf(day.reports, goal, 'r', dayStart);
    expect(keepsPace(minutesOf('x22'), clock(22, 11, 40), marks, registeredAt, PACE_SLACK_MINUTES, registeredAt)).toBe(true);
  });

  it('the whole evening counts: nothing is doubted, and the battery empties at the 86th rung, about 10:52 PM', () => {
    expect(doubtful(all, goal, 'r', start, null, registeredAt, registeredAt)).toEqual([]);
    const lock = day.evening.find((r) => r.name === named('x86'))?.at ?? 0;
    expect(lock).toBeGreaterThan(clock(22, 52));
    expect(lock).toBeLessThan(clock(22, 53));
    const upTo = (at: number) => all.filter((r) => r.at <= at);
    expect(countDay(read(upTo(lock - 1), lock - 1))).toBeLessThan(goal);
    expect(countDay(read(upTo(lock), lock))).toBe(goal);
    // And the phone is told the same: no rung of the evening asks for anything.
    for (const r of day.evening) {
      const earlier = marksOf(upTo(r.at - 1), goal, 'r', dayStart);
      expect(rungImpossible(minutesOf(r.name.split('~')[0]), r.at, dayStart, earlier, registeredAt, registeredAt)).toBe(false);
    }
  });

  it('the phone gets the same figures to pace each checkpoint by', () => {
    const rules = paceRules(goal, everything.map((c) => ({ name: c.id, minutes: c.minutes })));
    // Empty, 4:15, against the fifth cell 42.5 minutes below: all but twenty minutes, as before.
    expect(rules).toContainEqual({ name: 'cell-5', ms: 22.5 * minute });
    // Against the first cell, 212.5 below: three fifths of them, not 192.5 minutes.
    expect(rules).toContainEqual({ name: 'cell-1', ms: 127.5 * minute });
  });

  it('a burst is still far outside it', () => {
    const marks = marksOf(day.reports, goal, 'r', dayStart);
    const next = clock(22, 11, 40);
    // Forty minutes of rungs in four seconds, or the rung for 375 minutes an hour early.
    expect(keepsPace(minutesOf('x60'), next, marks, registeredAt, PACE_SLACK_MINUTES, registeredAt)).toBe(false);
    expect(keepsPace(minutesOf('x120'), next, marks, registeredAt, PACE_SLACK_MINUTES, registeredAt)).toBe(false);
    // 24 November: the 60-minute mark at 2:11 PM, then 100, 113 and 120 at 2:27:49.
    const nov = (h: number, m: number, sec = 0) => new Date(2026, 10, 24, h, m, sec).getTime();
    for (const minutes of [100, 113, 120]) expect(keepsPace(minutes, nov(14, 27, 49), [{ minutes: 60, at: nov(14, 11) }], 0)).toBe(false);
    // 1 December: every report of the burst that was refused then is refused now.
    const dec1 = december1();
    const before = doubtful(dec1.reports, 180, 'r', new Date(dec1.dayStart), null, dec1.registeredAt, 0).map((r) => r.name);
    expect(before.length).toBeGreaterThan(15);
    for (const r of dec1.burst.filter((b) => /^x(160|450|480)~/.test(b.name))) expect(before).toContain(r.name);
  });
});

describe('3 December: a refused rung is never the end of it', () => {
  // The same evening, but the count jumps: at 10:12 PM the rungs up to an hour past the goal come within a minute.
  // Nowhere near the farthest rungs, which were the only ones that could ask up to build 203.
  const jump = [...Array.from({ length: 39 }, (_, i) => 22 + i)].map((m, i) => ({ name: named(`x${m}`), at: clock(22, 12, 0) + i * 1000 }));
  const marks: RearmMark[] = [...everything.map((c) => ({ key: named(c.id), minutes: c.minutes })), ...keptRungs().map((k) => ({ key: named(k.id), minutes: k.minutes, kept: true }))];
  const storedOf = (reports: readonly Report[]): Record<string, number> => Object.fromEntries(reports.map((r) => [r.name, r.at]));
  const upTo = (at: number) => [...day.reports, ...jump].filter((r) => r.at < at);
  const refused = jump.filter((r) => rungImpossible(minutesOf(r.name.split('~')[0]), r.at, dayStart, marksOf(upTo(r.at), goal, 'r', dayStart), registeredAt, registeredAt));

  it('the first rung the pace rule refuses asks for counting to be set up again, whichever rung it is', () => {
    // The first six are within the room the rule leaves; from the 28th (too soon after the 225-minute mark at 9:37:49 PM) none can be true.
    expect(refused).toHaveLength(jump.length - 6);
    expect(refused[0].name).toBe(named('x28'));
    expect(asks(refused[0].at, 0)).toBe(true);
    // One request: the rest of the jump asks for nothing more.
    expect(asks(refused[1].at, refused[0].at)).toBe(false);
    expect(rearmAt(refused[0].at, registeredAt)).toBe(refused[0].at + REARM_WAIT_MS);
  });

  it('an essentials rung that is refused asks too: paced against the essentials\' own reports', () => {
    const kept = keptMarksOf(day.reports, 'r', dayStart);
    // The essentials stood at 84 minutes at 10:14:34 PM. Two hours of them a minute later cannot be true; 86 can.
    expect(rungImpossible(120, clock(22, 15, 30), dayStart, kept, registeredAt, registeredAt)).toBe(true);
    expect(rungImpossible(86, clock(22, 15, 30), dayStart, kept, registeredAt, registeredAt)).toBe(false);
  });

  it('and the notice comes once, not with every rung: after the extension has said it cannot, nothing asks until the app has registered the day', () => {
    const said = clock(22, 40);
    // Three times done today already: the notice went out at 10:40 PM. The rungs that follow ask for nothing.
    expect(asks(clock(22, 41), 0, said, clock(22, 27), dayStart)).toBe(false);
    expect(asks(clock(23, 30), 0, said, clock(22, 27), dayStart)).toBe(false);
    // The app was opened and counted again at 11:35 PM: a refused rung after that asks.
    expect(asks(clock(23, 50), 0, said, clock(23, 35), dayStart)).toBe(true);
    // And what was said yesterday stops nothing today.
    expect(asks(clock(9, 0) + 24 * 60 * minute, 0, said, clock(22, 27), dayStart + 24 * 60 * minute)).toBe(true);
    // With nothing said, as before.
    expect(asks(clock(22, 41), 0)).toBe(true);
  });

  it('not in the minute after a registration, when the phone reports the day afresh in no order', () => {
    const again = clock(22, 16);
    const stale = marksOf(day.reports, goal, 'r', dayStart);
    // On a day registered the night before, the reports not yet made afresh still have their old times.
    const before = new Date(2026, 11, 2, 23, 0).getTime();
    expect(rungImpossible(minutesOf('x60'), again + 5000, dayStart, stale, before, 0)).toBe(true);
    expect(rungImpossible(minutesOf('x60'), again + 5000, dayStart, stale, again, again)).toBe(false);
    expect(rungImpossible(minutesOf('x60'), again + SETTLE_MS + 5000, dayStart, stale, again, again)).toBe(true);
  });

  it('three minutes on the jump is forgotten, the phone reports the day afresh, and the evening goes on to lock', () => {
    const askedAt = refused[0].at;
    const again = clock(22, 16);
    const first = rearm({ now: again, askedAt, dayStart, registeredAt, reReportsFrom: registeredAt, guard: null, noted: null, marks, stored: storedOf([...day.reports, ...jump]) });
    for (const r of jump) expect(first.forget).toContain(r.name);
    // What was known two minutes before the request, at 10:10:06 PM: the 16th rung was in, so less than the 17th, give or take twenty minutes.
    expect(first.note).toEqual({ at: askedAt - REARM_MARGIN_MS, most: minutesOf('x17') + PACE_SLACK_MINUTES });
    const kept = [...day.reports, ...jump].filter((r) => !first.forget.includes(r.name));
    // The phone's count really stood at 285 minutes by then, and 84 of essentials: reported afresh within seconds.
    const afresh = [...everything.filter((c) => c.minutes <= 285), ...keptRungs().filter((k) => k.minutes <= 84)].map((c, i) => ({ name: named(c.id), at: again + 5000 + (i % 20) * 1000 }));
    const after = [...kept.filter((r) => !afresh.some((a) => a.name === r.name)), ...afresh];
    expect(doubtful(after, goal, 'r', start, first.guard, first.registeredAt, first.reReportsFrom)).toEqual([]);
    expect(everythingCounted(read(after, again + SETTLE_MS + 5000, first.guard, first.registeredAt, first.reReportsFrom))).toBe(285);
    // The rest of the evening at the clock's own speed: the 86th rung, which locks, 56 minutes later.
    const later = [...after, ...Array.from({ length: 56 }, (_, i) => ({ name: named(`x${31 + i}`), at: again + (i + 1) * minute })).filter((r) => minutesOf(r.name.split('~')[0]) > 0)];
    const lockAt = again + 56 * minute;
    expect(doubtful(later, goal, 'r', start, first.guard, first.registeredAt, first.reReportsFrom)).toEqual([]);
    expect(countDay(read(later, lockAt, first.guard, first.registeredAt, first.reReportsFrom))).toBe(goal);
  });
});

describe('3 December: counted again from a figure an hour old', () => {
  // The app counted again at 11:16:15 PM from what was known when the miscount began: at most 297 minutes at 10:11:40 PM.
  const noted = { at: clock(22, 11, 40), most: 297 };
  const again = clock(23, 16, 15);

  it('up to build 203 the guard took the phone\'s own figure, reported afresh, for a wrong reading a second time', () => {
    // As the readout had it: "reports until 11:26:15 PM judged from 5:14:40 PM".
    const before = { from: noted.at - noted.most * minute, opens: again, closes: again + GUARD_MS };
    expect(before.from).toBe(clock(17, 14, 40));
    const afresh = [...everything.filter((c) => c.minutes <= 375), ...keptRungs().filter((k) => k.minutes <= 84)].map((c, i) => ({ name: named(c.id), at: again + 3000 + (i % 10) * 1000 }));
    const wrong = doubtful(afresh, goal, 'r', start, before, again, registeredAt).map((r) => r.name.split('~')[0]);
    // 365 minutes and more could not be true by a guard that allowed 363: the red "Not counting" card after the lock.
    expect(wrong).toEqual(['x110', 'x115', 'x120']);
  });

  it('now the guard leaves room for a count that ran ahead of the clock since the figure was noted', () => {
    expect(catchUpMinutes(20)).toBe(0);
    expect(catchUpMinutes(30)).toBe(0);
    expect(catchUpMinutes(60)).toBe(20);
    const guard = guardFor(noted, again, start);
    const ago = (again - noted.at) / minute;
    expect(guard).toEqual({ from: noted.at - (noted.most + catchUpMinutes(ago)) * minute, opens: again, closes: again + GUARD_MS });
    const afresh = [...everything.filter((c) => c.minutes <= 375), ...keptRungs().filter((k) => k.minutes <= 84)].map((c, i) => ({ name: named(c.id), at: again + 3000 + (i % 10) * 1000 }));
    expect(doubtful(afresh, goal, 'r', start, guard, again, registeredAt)).toEqual([]);
    expect(countDay(read(afresh, again + SETTLE_MS + 5000, guard, again, registeredAt))).toBe(goal);
    // A figure noted a moment before the registration guards it as closely as ever.
    expect(guardFor({ at: again - 5 * minute, most: 297 }, again, start)?.from).toBe(again - 5 * minute - 297 * minute);
    // And it still rules out what cannot be: it allows 386 minutes of everything here, not 395.
    const far = [{ name: named('x140'), at: again + 3000 }];
    expect(doubtful(far, goal, 'r', start, guard, again, registeredAt)).toHaveLength(1);
  });
});

describe('what was refused is written down before it is forgotten', () => {
  it('how many, and a few of them with their times, the first and the last always', () => {
    expect(refusedSummary(day.evening.slice(0, 3))).toBe('3: x22 22:11:40, x23 22:12:18, x24 22:12:56');
    const line = refusedSummary(day.evening);
    expect(line.startsWith('60: x22 22:11:40, ')).toBe(true);
    expect(line.endsWith(', x120 23:14:00')).toBe(true);
    expect(line.split(', ')).toHaveLength(8);
  });
});

describe('the phone follows the same rules (the library patch and the widget)', () => {
  const { readFileSync } = require('fs');
  const { join } = require('path');
  const file = (name: string) => readFileSync(join(__dirname, '../../..', name), 'utf8');
  const patch = file('patches/react-native-device-activity+0.6.1.patch');
  const added = patch
    .split('\n')
    .filter((line) => line.startsWith('+'))
    .map((line) => line.slice(1))
    .join('\n');
  const widget = file('targets/widget/PlainlimitWidget.swift');
  const app = file('src/platform/screenTime.ts');

  it('one pace rule, with the same share, wherever a report is paced', () => {
    expect(added).toContain(`let plainlimitPaceShare = ${PACE_SHARE}`);
    expect(added).toContain('return min(apart - plainlimitPaceSlackMinutes, apart * plainlimitPaceShare)');
    // The lock's own check, the extension's reading of what was counted before a burst, and a rung's request.
    expect(added).toContain('if at < mark.at + plainlimitPaceGap(minutes - mark.minutes) * 60_000 { return false }');
    expect(added).toContain('if mark.at < earlier.at + plainlimitPaceGap(mark.minutes - earlier.minutes) * 60_000 {');
    expect(added).toContain('if now < at + plainlimitPaceGap(minutes - below) * 60_000 { return true }');
    // Nothing is left that allows twenty minutes and no more.
    expect(added).not.toContain('- plainlimitPaceSlackMinutes) * 60_000');
    expect(widget).toContain(`let paceShare = ${PACE_SHARE}`);
    expect(widget).toContain('return min(apart - paceSlackMinutes, apart * paceShare)');
    expect(widget).toContain('if at < mark.at + paceGap(minutes - mark.minutes) * 60_000 { return false }');
    expect(widget).not.toContain('- paceSlackMinutes) * 60_000');
  });

  it('every rung asks, read from the one list, and not in the settling after a registration', () => {
    expect(app).toContain("trip: { minutes, list }");
    expect(app).toContain("rungTrip(event.minutes, 'everything')");
    expect(app).toContain("rungTrip(event.minutes, 'kept')");
    expect(app).toContain('for (const event of plan.kept) {');
    expect(added).toContain('if let list = trip["list"] as? String, plainlimitOutOfPace(minutes: minutes, list: list) {');
    const rule = added.slice(added.indexOf('func plainlimitOutOfPace('), added.indexOf('func plainlimitOutOfPace(') + 1500);
    expect(rule).toContain('userDefaults?.dictionary(forKey: "plainlimit_tally")');
    expect(rule).toContain('if registeredAt > 0 && now >= registeredAt && now <= registeredAt + plainlimitSettleMs { return false }');
    expect(rule).toContain('(record[list] as? [[String: Any]]) ?? []');
    expect(rule).toContain('if reReported || at >= now || below >= minutes { continue }');
  });

  it('the guard it works out for itself leaves the same room', () => {
    expect(added).toContain('let catchUp = max(0, notedAgo / plainlimitPaceShare - notedAgo - plainlimitPaceSlackMinutes)');
    expect(added).toContain('"from": max(start, notedAt - (notedMost + catchUp) * 60_000),');
  });

  it('says once that it cannot do the work', () => {
    expect(added).toContain(`userDefaults?.set(now, forKey: "${REARM_SAID_KEY}")`);
    const ask = added.slice(added.indexOf('func plainlimitRearmSoon('), added.indexOf('func plainlimitRearmSoon(') + 1800);
    expect(ask).toContain(`forKey: "${REARM_SAID_KEY}")`);
    expect(ask).toContain('if said > registeredAt && said <= now {');
    expect(ask).toContain('if said >= plainlimitDayStart(rechargeMinute: rechargeMinute, countFrom: 0, now: Date()) { return }');
    // Before the request is written down or the timer set.
    expect(ask.indexOf('if said > registeredAt')).toBeLessThan(ask.indexOf('forKey: "plainlimit_rearm_asked")\n  plainlimitRearmLog("asked by'));
  });

  it('the app writes down what it is about to forget', () => {
    expect(app).toContain('if (wrong.length > 0) rearmNote(`refused: ${refusedSummary(wrong)}`);');
  });
});

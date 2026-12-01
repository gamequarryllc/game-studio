import { askChosenOn, askSwitch, DEFAULT_ASK_FIRST, repairAskFirst } from '../askFirst';
import { changesFree, startWaiting } from '../changes';
import { goalAtRecharge } from '../goal';
import { DEFAULT_MORNING, morningChosenOn, morningSwitch, repairMorning } from '../morning';
import { repairSettings } from '../settings';
import type { Doc } from '../types';

// One rule for every setting that loosens the day (the owner, 2026-12-01):
// stricter at once, looser from the next recharge, and everything at once on
// setup's day or while an emergency pass runs.

const now = new Date(2026, 11, 1, 12, 0);
const on = { ...DEFAULT_ASK_FIRST, on: true };

function doc(extra: Partial<Doc> = {}, settings: Record<string, unknown> = {}): Doc {
  return {
    v: 1,
    settings: repairSettings({ goalMinutes: 180, rechargeMinute: 360, ...settings }),
    day: { periodStart: new Date(2026, 11, 1, 6, 0).toISOString(), usedMinutes: 60, topUps: 0, unlockedUntil: null, uncounted: false, startGoalMinutes: 180 },
    watching: true,
    setupDone: true,
    history: [],
    ...extra,
  } as Doc;
}

describe('when changes are free', () => {
  it('on the day setup finished in, and while a pass runs, and not otherwise', () => {
    expect(changesFree(doc(), now)).toBe(false);
    expect(changesFree(doc({ day: { ...doc().day, firstDay: true } }), now)).toBe(true);
    expect(changesFree(doc({ record: { passes: 0, passUntil: new Date(now.getTime() + 60_000).toISOString() } as Doc['record'] }), now)).toBe(true);
    expect(changesFree(doc({ record: { passes: 0, passUntil: new Date(now.getTime() - 60_000).toISOString() } as Doc['record'] }), now)).toBe(false);
  });
});

describe('Second thought off waits for the recharge', () => {
  it('stays on until then, and says it is switched off', () => {
    const off = askSwitch(on, false, false);
    expect(off).toEqual({ ...on, offAtRecharge: true });
    expect(askChosenOn(off)).toBe(false);
    expect(goalAtRecharge(repairSettings({ goalMinutes: 180, askFirst: off })).settings.askFirst).toEqual({ ...on, on: false });
  });

  it('switches on at once, taking back an off that was waiting, and off at once when free', () => {
    expect(askSwitch({ ...on, offAtRecharge: true }, true, false)).toEqual(on);
    expect(askSwitch({ ...DEFAULT_ASK_FIRST }, true, false)).toEqual(on);
    expect(askSwitch(on, false, true)).toEqual({ ...on, on: false });
  });

  it('reads a waiting off back only while on', () => {
    expect(repairAskFirst({ ...on, offAtRecharge: true }).offAtRecharge).toBe(true);
    expect(repairAskFirst({ ...on, on: false, offAtRecharge: true }).offAtRecharge).toBeUndefined();
  });
});

describe('the morning check-in off waits for the recharge', () => {
  const since = new Date(2026, 10, 30, 20, 0).toISOString();
  const morning = { ...DEFAULT_MORNING, on: true, since };

  it('keeps this morning, and is off from the next', () => {
    const off = morningSwitch(morning, false, now, false);
    expect(off).toEqual({ ...morning, offAtRecharge: true });
    expect(morningChosenOn(off)).toBe(false);
    expect(goalAtRecharge(repairSettings({ goalMinutes: 180, morning: off })).settings.morning).toEqual({ ...morning, on: false });
  });

  it('switched back on keeps its start, so a morning that is waiting still is', () => {
    expect(morningSwitch({ ...morning, offAtRecharge: true }, true, now, false)).toEqual(morning);
    expect(morningSwitch(morning, false, now, true)).toEqual({ ...morning, on: false });
    expect(repairMorning({ ...morning, offAtRecharge: true })?.offAtRecharge).toBe(true);
  });
});

describe('a pass starts what was waiting', () => {
  it('a higher goal, Second thought off and easier limits, and the morning off', () => {
    const base = doc({}, { askFirst: { ...on, growing: true, offAtRecharge: true }, morning: { ...DEFAULT_MORNING, on: true, since: now.toISOString(), offAtRecharge: true } });
    // The goal waiting is put in after reading back, which checks it against the day.
    const waiting = { ...base, settings: { ...base.settings, nextGoalMinutes: 240 } };
    const started = startWaiting(waiting);
    expect(started.settings.goalMinutes).toBe(240);
    expect(started.settings.nextGoalMinutes).toBeUndefined();
    expect(started.day.startGoalMinutes).toBe(240);
    expect(started.settings.askFirst).toEqual({ ...on, on: false, growing: true });
    expect(started.settings.morning?.on).toBe(false);
  });

  it('leaves settings with nothing waiting as they are', () => {
    const plain = doc({}, { askFirst: on });
    expect(startWaiting(plain).settings).toEqual(plain.settings);
  });
});

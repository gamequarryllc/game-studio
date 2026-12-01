import { askGate, askShieldCopy, opensOf, withOpen, askShut, askTitle, chosenHarder, DEFAULT_ASK_FIRST, harderAtRecharge, harderShort, repairAskFirst, restEnds, restWords, sumsForOpen, withHarder, type AskFirst } from '../askFirst';
import { goalAtRecharge } from '../goal';
import { repairSettings } from '../settings';

// Second thought made harder (the owner, 2026-12-01): growing sums, a limit
// on opens a day, and a rest after use. All off unless chosen.

const on: AskFirst = { ...DEFAULT_ASK_FIRST, on: true };
/** The same count for the app and for all apps. */
const both = (n: number) => ({ app: n, all: n });

describe('growing sums', () => {
  it('asks for one sum each time while it is off', () => {
    for (const opens of [0, 1, 5, 40]) expect(sumsForOpen(on, opens)).toBe(1);
  });

  it('asks for one more sum each open since the recharge, with no cap', () => {
    const grow = { ...on, growing: true };
    expect([0, 1, 2, 3, 9, 49].map((n) => sumsForOpen(grow, n))).toEqual([1, 2, 3, 4, 10, 50]);
  });

  it('reads an odd count as no opens yet', () => {
    expect(sumsForOpen({ growing: true }, -3)).toBe(1);
    expect(sumsForOpen({ growing: true }, 2.7)).toBe(3);
  });

  it('says how many sums are asked for', () => {
    expect(askTitle(1)).toBe('One sum to open');
    expect(askTitle(4)).toBe('4 sums to open');
  });

  it('the lock screen says how it grows, as it is written ahead of the next open', () => {
    const plain = askShieldCopy('use', '6 AM');
    const grow = askShieldCopy('use', '6 AM', false, true);
    expect(plain.secondary).toBe('Solve one sum');
    expect(grow.secondary).toBe('Solve the sums');
    expect(grow.line).toContain('Each open today asks for one more sum');
    expect(askShieldCopy(10, '6 AM', true, true).line).toContain('The sums still open');
  });
});

describe('opens a day and rest after use', () => {
  const now = Date.parse('2026-12-01T12:00:00Z');

  it('lets every open through with no limit and no rest', () => {
    expect(askGate(on, both(200), 0, now)).toEqual({ kind: 'ok', sums: 1 });
  });

  it('stops once the day’s opens are used up, until the recharge', () => {
    const three = { ...on, opensADay: 3 as const };
    expect(askGate(three, both(2), 0, now)).toEqual({ kind: 'ok', sums: 1 });
    expect(askGate(three, both(3), 0, now)).toEqual({ kind: 'limit', opens: 3 });
    expect(askGate(three, both(7), 0, now)).toEqual({ kind: 'limit', opens: 3 });
  });

  it('keeps the apps shut while they rest, then lets them open', () => {
    const until = now + 10 * 60_000;
    expect(askGate(on, both(1), until, now)).toEqual({ kind: 'rest', until });
    expect(askGate(on, both(1), until, until)).toEqual({ kind: 'ok', sums: 1 });
  });

  it('puts the day’s limit before the rest', () => {
    expect(askGate({ ...on, opensADay: 3 }, both(3), now + 60_000, now).kind).toBe('limit');
  });

  it('grows the sums alongside a limit', () => {
    expect(askGate({ ...on, growing: true, opensADay: 5 }, both(4), 0, now)).toEqual({ kind: 'ok', sums: 5 });
  });

  it('counts the rest from when the apps were covered again', () => {
    expect(restEnds(now, 15)).toBe(now + 15 * 60_000);
    expect(restEnds(now, 0)).toBe(0);
    expect(restEnds(0, 30)).toBe(0);
  });

  it('says why the sum can’t be offered', () => {
    expect(askShut({ kind: 'limit', opens: 5 }, '6 AM', '').title).toBe('No opens left today');
    expect(askShut({ kind: 'limit', opens: 5 }, '6 AM', '').line).toContain('6 AM');
    expect(askShut({ kind: 'rest', until: now }, '6 AM', '12:30 PM').line).toContain('12:30 PM');
  });
});

describe('the "Make it harder" row and saved copies', () => {
  it('says Off, or what is on', () => {
    expect(harderShort(on)).toBe('Off');
    expect(harderShort({ ...on, growing: true })).toBe('Growing sums');
    expect(harderShort({ ...on, opensADay: 5, restMinutes: 60 })).toBe('5 a day, 1 hour rest');
    expect(harderShort({ ...on, growing: true, restMinutes: 15 })).toBe('Growing sums, 15 min rest');
    expect(restWords(30)).toBe('30 min');
  });

  it('keeps each choice only when it differs from the default', () => {
    expect(repairAskFirst({ on: true, openMinutes: 10, whileInUse: true, growing: true, opensADay: 5, restMinutes: 30, wholeList: true })).toEqual({
      on: true,
      openMinutes: 10,
      whileInUse: true,
      growing: true,
      opensADay: 5,
      restMinutes: 30,
      wholeList: true,
    });
    expect(repairAskFirst({ on: true, openMinutes: 10, whileInUse: true, growing: false, opensADay: 0, restMinutes: 0, wholeList: false })).toEqual({ on: true, openMinutes: 10, whileInUse: true });
  });

  it('drops numbers that aren’t choices', () => {
    const r = repairAskFirst({ on: true, openMinutes: 5, opensADay: 4, restMinutes: 45, growing: 'yes' });
    expect(r).toEqual({ on: true, openMinutes: 5 });
  });
});

describe('easier waits for the recharge, harder starts at once (the owner, 2026-12-01)', () => {
  const hard: AskFirst = { ...on, growing: true, opensADay: 3, restMinutes: 30 };

  it('starts a harder choice at once', () => {
    expect(withHarder(on, { growing: true }, false)).toEqual({ ...on, growing: true });
    expect(withHarder({ ...on, opensADay: 10 }, { opensADay: 3 }, false)).toEqual({ ...on, opensADay: 3 });
    expect(withHarder(on, { opensADay: 5 }, false)).toEqual({ ...on, opensADay: 5 });
    expect(withHarder({ ...on, restMinutes: 15 }, { restMinutes: 60 }, false)).toEqual({ ...on, restMinutes: 60 });
  });

  it('keeps an easier choice for the recharge, and what is in effect until then', () => {
    const eased = withHarder(hard, { growing: false, opensADay: 0, restMinutes: 15 }, false);
    expect(eased).toMatchObject({ growing: true, opensADay: 3, restMinutes: 30, easier: { growing: false, opensADay: 0, restMinutes: 15 } });
    expect(askGate(eased, both(3), 0, 0).kind).toBe('limit');
    expect(chosenHarder(eased)).toEqual({ growing: false, opensADay: 0, restMinutes: 15 });
    expect(harderShort(eased)).toBe('15 min rest');
    expect(withHarder(hard, { opensADay: 5 }, false).easier).toEqual({ opensADay: 5 });
  });

  it('starts easier choices at the recharge', () => {
    const eased = withHarder(hard, { growing: false, opensADay: 0 }, false);
    expect(harderAtRecharge(eased)).toEqual({ ...on, restMinutes: 30 });
    const settings = repairSettings({ goalMinutes: 180, rechargeMinute: 360, askFirst: eased });
    expect(goalAtRecharge(settings).settings.askFirst).toEqual({ ...on, restMinutes: 30 });
  });

  it('takes back a waiting change when what is in effect is chosen again, or something harder', () => {
    const eased = withHarder(hard, { restMinutes: 0 }, false);
    expect(withHarder(eased, { restMinutes: 30 }, false)).toEqual(hard);
    expect(withHarder(eased, { restMinutes: 60 }, false)).toEqual({ ...hard, restMinutes: 60 });
  });

  it('starts everything at once when free', () => {
    expect(withHarder(hard, { growing: false, opensADay: 0, restMinutes: 0 }, true)).toEqual(on);
  });

  it('reads waiting choices back only while they are easier', () => {
    expect(repairAskFirst({ ...hard, easier: { growing: false, opensADay: 5, restMinutes: 45 } }).easier).toEqual({ growing: false, opensADay: 5 });
    expect(repairAskFirst({ ...on, easier: { growing: false, opensADay: 3 } }).easier).toBeUndefined();
  });
});

describe('opens counted app by app', () => {
  it('counts each app on its own, and all together', () => {
    let day: { askOpens?: number; askOpensBy?: Record<string, number> } = {};
    day = withOpen(day, 'app-a');
    day = withOpen(day, 'app-a');
    day = withOpen(day, 'app-b');
    expect(opensOf(day, 'app-a')).toBe(2);
    expect(opensOf(day, 'app-b')).toBe(1);
    expect(opensOf(day, 'app-c')).toBe(0);
    expect(day.askOpens).toBe(3);
    const grow = { ...on, growing: true, opensADay: 3 as const };
    expect(askGate(grow, { app: opensOf(day, 'app-a'), all: 2 }, 0, 0)).toEqual({ kind: 'ok', sums: 3 });
    expect(askGate(grow, { app: opensOf(day, 'app-b'), all: 2 }, 0, 0)).toEqual({ kind: 'ok', sums: 2 });
    // The day's limit is for all the apps together.
    expect(askGate(grow, { app: opensOf(day, 'app-c'), all: day.askOpens ?? 0 }, 0, 0)).toEqual({ kind: 'limit', opens: 3 });
  });
});

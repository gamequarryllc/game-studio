import { askGate, askShieldCopy, askShut, askTitle, DEFAULT_ASK_FIRST, harderShort, repairAskFirst, restEnds, restWords, sumsForOpen, type AskFirst } from '../askFirst';

// Second thought made harder (the owner, 2026-12-01): growing sums, a limit
// on opens a day, and a rest after use. All off unless chosen.

const on: AskFirst = { ...DEFAULT_ASK_FIRST, on: true };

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
    expect(askGate(on, 200, 0, now)).toEqual({ kind: 'ok', sums: 1 });
  });

  it('stops once the day’s opens are used up, until the recharge', () => {
    const three = { ...on, opensADay: 3 as const };
    expect(askGate(three, 2, 0, now)).toEqual({ kind: 'ok', sums: 1 });
    expect(askGate(three, 3, 0, now)).toEqual({ kind: 'limit', opens: 3 });
    expect(askGate(three, 7, 0, now)).toEqual({ kind: 'limit', opens: 3 });
  });

  it('keeps the apps shut while they rest, then lets them open', () => {
    const until = now + 10 * 60_000;
    expect(askGate(on, 1, until, now)).toEqual({ kind: 'rest', until });
    expect(askGate(on, 1, until, until)).toEqual({ kind: 'ok', sums: 1 });
  });

  it('puts the day’s limit before the rest', () => {
    expect(askGate({ ...on, opensADay: 3 }, 3, now + 60_000, now).kind).toBe('limit');
  });

  it('grows the sums alongside a limit', () => {
    expect(askGate({ ...on, growing: true, opensADay: 5 }, 4, 0, now)).toEqual({ kind: 'ok', sums: 5 });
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

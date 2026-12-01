import { cleanItem, DEFAULT_MORNING, MORNING_ITEM_MAX, MORNING_MOST, MORNING_PRESETS, morningDue, morningItems, morningNotice, morningShieldCopy, morningSwitch, repairMorning, toggleItem, withOwnItem, type Morning } from '../morning';

// The morning check-in before the first unlock after the recharge (the owner,
// 2026-11-27 and 2026-12-01).

const since = '2026-11-30T20:00:00.000Z';
const on: Morning = { ...DEFAULT_MORNING, on: true, since };
const today = { periodStart: '2026-12-01T11:00:00.000Z' };

describe('when the morning is due', () => {
  it('is due on the first battery after it was switched on, until done', () => {
    expect(morningDue(on, today, true)).toBe(true);
    expect(morningDue(on, { ...today, morningDone: true }, true)).toBe(false);
  });

  it('waits for the next recharge when switched on mid-battery', () => {
    expect(morningDue({ ...on, since: '2026-12-01T15:00:00.000Z' }, today, true)).toBe(false);
  });

  it('is never due while off, or while nothing counts', () => {
    expect(morningDue({ ...on, on: false }, today, true)).toBe(false);
    expect(morningDue(undefined, today, true)).toBe(false);
    expect(morningDue(on, today, false)).toBe(false);
    expect(morningDue({ on: true, task: 'list', items: [] }, today, true)).toBe(false);
  });

  it('notes when it was switched on, so the first morning is the next one', () => {
    const now = new Date('2026-12-01T16:00:00Z');
    expect(morningSwitch(DEFAULT_MORNING, true, now)).toEqual({ ...DEFAULT_MORNING, on: true, since: now.toISOString() });
    expect(morningSwitch(on, false, now).on).toBe(false);
  });
});

describe('the list', () => {
  it('ticks items on at the end while there is room, and off wherever they are', () => {
    const three = ['A', 'B', 'C'];
    expect(toggleItem(three, 'B')).toEqual(['A', 'C']);
    expect(toggleItem(three, 'D')).toEqual(['A', 'B', 'C', 'D']);
    const full = ['A', 'B', 'C', 'D', 'E'];
    expect(full).toHaveLength(MORNING_MOST);
    expect(toggleItem(full, 'F')).toEqual(full);
  });

  it('adds an item of one’s own once, tidied, while there is room', () => {
    expect(withOwnItem(['Make the bed'], '  Feed   the cat ')).toEqual(['Make the bed', 'Feed the cat']);
    expect(withOwnItem(['Feed the cat'], 'feed THE cat')).toEqual(['Feed the cat']);
    expect(withOwnItem([], '   ')).toEqual([]);
    expect(withOwnItem(['A', 'B', 'C', 'D', 'E'], 'F')).toHaveLength(MORNING_MOST);
    expect(cleanItem('x'.repeat(80))).toHaveLength(MORNING_ITEM_MAX);
  });

  it('asks for own words only with Pro, and never for an empty list', () => {
    const mine: Morning = { ...on, items: ['Feed the cat', 'Make the bed'] };
    expect(morningItems(mine, true)).toEqual(['Feed the cat', 'Make the bed']);
    expect(morningItems(mine, false)).toEqual(['Make the bed']);
    expect(morningItems({ ...on, items: ['Feed the cat'] }, false)).toEqual(DEFAULT_MORNING.items);
    for (const item of DEFAULT_MORNING.items) expect(MORNING_PRESETS).toContain(item);
  });
});

describe('saved copies and words', () => {
  it('reads nothing saved as off', () => {
    expect(repairMorning(undefined)).toBeUndefined();
    expect(repairMorning('on')).toBeUndefined();
  });

  it('puts odd parts right', () => {
    expect(repairMorning({ on: true, since, task: 'sums', items: ['Shower', 'Shower', 7, ''] })).toEqual({ on: true, since, task: 'sums', items: ['Shower'] });
    expect(repairMorning({ on: true, task: 'yoga', items: [] })).toEqual({ on: false, task: 'list', items: DEFAULT_MORNING.items });
  });

  it('keeps the safe button first on the lock screen, and opens the check-in from its notice', () => {
    expect(morningShieldCopy('list').primary).toBe('Close this app');
    expect(morningShieldCopy('sums').secondary).toBe('Solve the sums');
    expect(morningNotice('list').route).toBe('/morning');
  });
});

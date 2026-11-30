import { askFirstFor, proFeatures, proStartIndex, proWays, sumLevelFor, widgetRecord } from '../pro';
import { DEFAULT_SETTINGS } from '../settings';

// What Pro adds in a copy of the app that offers every way to unlock, as a test build does.
const PRO_FEATURES = proFeatures(['sums', 'pushUps', 'typing', 'pause']);

describe('what Pro changes', () => {
  it('uses the chosen sums with Pro and normal ones without it', () => {
    const hard = { ...DEFAULT_SETTINGS, sumLevel: 'hard' as const };
    expect(sumLevelFor(hard, true)).toBe('hard');
    expect(sumLevelFor(hard, false)).toBe('normal');
    expect(sumLevelFor({ ...DEFAULT_SETTINGS, sumLevel: undefined }, true)).toBe('normal');
  });

  it('runs Second thought with Pro and not without it, keeping the choices either way', () => {
    const on = { ...DEFAULT_SETTINGS, askFirst: { on: true, openMinutes: 15 as const, whileInUse: false } };
    expect(askFirstFor(on, true)).toEqual({ on: true, openMinutes: 15, whileInUse: false });
    expect(askFirstFor(on, false)).toEqual({ on: false, openMinutes: 15, whileInUse: false });
    expect(askFirstFor({ ...DEFAULT_SETTINGS, askFirst: undefined }, true).on).toBe(false);
  });

  it('lists Second thought among what Pro adds', () => {
    expect(PRO_FEATURES.map((f) => f.title)).toContain('Second thought');
  });

  it('opens the Pro screen on the card a screen asks for, and on the first one otherwise', () => {
    expect(new Set(PRO_FEATURES.map((f) => f.key)).size).toBe(PRO_FEATURES.length);
    expect(PRO_FEATURES[proStartIndex('sums', PRO_FEATURES)].key).toBe('sums');
    expect(PRO_FEATURES[proStartIndex('lockMessage', PRO_FEATURES)].key).toBe('lockMessage');
    expect(PRO_FEATURES[proStartIndex('earn', PRO_FEATURES)].key).toBe('earn');
    expect(proStartIndex(undefined, PRO_FEATURES)).toBe(0);
    expect(proStartIndex('nonsense', PRO_FEATURES)).toBe(0);
    expect(proStartIndex(['sums'], PRO_FEATURES)).toBe(0);
  });

  it('has one card for earning time, which names only the ways this copy of the app offers', () => {
    const card = (offered: Parameters<typeof proFeatures>[0]) => proFeatures(offered).find((f) => f.key === 'earn');
    expect(card(['sums', 'pushUps', 'typing', 'pause'])).toEqual({ key: 'earn', title: 'Ways to earn time', line: 'Push-ups, typing or a pause instead of sums, and shorter unlocks.' });
    expect(card(['sums', 'pushUps'])?.line).toBe('Push-ups instead of sums, and shorter unlocks.');
    expect(card(['sums', 'pushUps', 'typing', 'pause', 'tag'])?.line).toBe('Push-ups, typing, a pause or a tag instead of sums, and shorter unlocks.');
    expect(card(['sums', 'typing', 'pause'])?.line).toBe('Typing or a pause instead of sums, and shorter unlocks.');
    // The App Store copy before any other way is passed: the lengths alone, and no way is named.
    const alone = card(['sums']);
    expect(alone?.title).toBe('Shorter unlocks');
    expect(alone?.line).not.toMatch(/push|typing|pause|instead of sums/i);
    expect(proWays(['sums'])).toEqual([]);
    expect(proWays(['sums', 'pushUps', 'pause'])).toEqual(['pushUps', 'pause']);
    // The same number of cards either way, so "Unlock all six" holds.
    expect(proFeatures(['sums']).length).toBe(PRO_FEATURES.length);
  });
});

describe('the large widget record', () => {
  it('carries the streak, passes, perfect weeks and this week as one letter a day', () => {
    const day = (cell: 'under' | 'ranOut' | 'partly' | 'none' | 'future') => ({ cell, pass: false });
    const view = {
      streakDays: 34,
      bestDays: 41,
      perfectWeeks: 3,
      passes: 2,
      nextPass: new Date(),
      used: [],
      weeks: [{ start: '2026-11-16', perfect: false, days: [day('under'), day('ranOut'), day('partly'), day('none'), day('future'), day('future'), day('future')] }],
    };
    expect(widgetRecord(view, true)).toEqual({ pro: true, streak: 34, passes: 2, perfect: 3, week: 'urpnfff' });
    expect(widgetRecord({ ...view, weeks: [] }, false).week).toBe('fffffff');
  });
});

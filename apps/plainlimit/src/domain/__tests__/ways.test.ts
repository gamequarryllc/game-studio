import { monitorPlan, puzzleNotice } from '../monitorPlan';
import { DEFAULT_SETTINGS, repairSettings } from '../settings';
import { emptyCopy } from '../shield';
import type { Settings } from '../types';
import { DEFAULT_LENGTHS, DEFAULT_WAY, LENGTHS_LINE, UNLOCK_LENGTHS, WAYS, WAY_IDS, amountWords, choiceNeedsPro, earnStep, isWayId, ladderWords, lengthsOf, offerLine, offerWords, unlockMinutes, wayNotOffered, wayOf, waysOffered, withoutProChoices, withoutUnofferedWay, type Way, type WayId } from '../ways';

const base: Settings = { ...DEFAULT_SETTINGS, emptyLevel: 'work' };

describe('ways to unlock', () => {
  it('sums are the default, and free', () => {
    expect(DEFAULT_WAY).toBe('sums');
    expect(wayOf({}).id).toBe('sums');
    expect(WAYS[DEFAULT_WAY].pro).toBe(false);
    expect(choiceNeedsPro(base)).toBe(false);
  });

  it('the app\'s own unlocks cost more and give less each time, as they always did', () => {
    expect([0, 1, 2, 3, 4, 9].map((n) => earnStep({}, n))).toEqual([
      { way: 'sums', count: 3, minutes: 15 },
      { way: 'sums', count: 5, minutes: 10 },
      { way: 'sums', count: 7, minutes: 5 },
      { way: 'sums', count: 10, minutes: 5 },
      { way: 'sums', count: 13, minutes: 5 },
      { way: 'sums', count: 28, minutes: 5 },
    ]);
  });

  it('one length for every unlock changes the minutes only: the work still grows', () => {
    expect([0, 1, 2, 3].map((n) => earnStep({ unlockLengths: 'five' }, n))).toEqual([
      { way: 'sums', count: 3, minutes: 5 },
      { way: 'sums', count: 5, minutes: 5 },
      { way: 'sums', count: 7, minutes: 5 },
      { way: 'sums', count: 10, minutes: 5 },
    ]);
    expect([0, 1, 5].map((n) => unlockMinutes('ten', n))).toEqual([10, 10, 10]);
    expect([0, 1, 2, 5].map((n) => unlockMinutes('shorter', n))).toEqual([15, 10, 5, 5]);
    // No unlock is ever longer than the app's own first one.
    for (const lengths of UNLOCK_LENGTHS) for (let n = 0; n < 6; n += 1) expect(unlockMinutes(lengths, n)).toBeLessThanOrEqual(15);
  });

  it('says an unlock in words', () => {
    const first = earnStep({}, 0);
    expect(amountWords(first)).toBe('3 sums');
    expect(amountWords({ way: 'sums', count: 1 })).toBe('1 sum');
    expect(offerWords(first)).toBe('solve 3 sums for 15 more minutes');
    expect(offerLine(first)).toBe('Solve 3 sums for 15 more minutes');
    expect(WAYS.sums.taskInShort).toBe('solve sums');
  });

  it('every way is listed under its own id, with words that hold for one and for many', () => {
    for (const id of WAY_IDS) {
      const way = WAYS[id];
      expect(way.id).toBe(id);
      expect(way.name).not.toBe('');
      expect(way.inWords).toMatch(/^[a-z]/);
      for (const count of [1, 3, 28]) {
        expect(way.amount(count)).not.toBe('');
        expect(way.task(count)).toMatch(/^[a-z]/);
      }
      // Each unlock asks for at least as much as the one before.
      for (let n = 0; n < 12; n += 1) expect(way.work(n + 1)).toBeGreaterThanOrEqual(way.work(n));
      expect(way.work(0)).toBeGreaterThan(0);
    }
  });

  it('says the first three unlocks in one line, the way and the lengths together', () => {
    expect(ladderWords({})).toBe('3 sums for 15 minutes, then 5 sums for 10, then 7 sums for 5.');
    expect(ladderWords({ unlockLengths: 'ten' })).toBe('3 sums, then 5 sums, then 7 sums: 10 minutes every time.');
    expect(ladderWords({ unlockWay: 'pushUps', unlockLengths: 'five' })).toBe('10 push-ups, then 15 push-ups, then 20 push-ups: 5 minutes every time.');
    expect(ladderWords({ unlockWay: 'pause' })).toBe('A 1-minute pause for 15 minutes, then a 2-minute pause for 10, then a 3-minute pause for 5.');
    expect(ladderWords({ unlockWay: 'typing' })).toBe('2 sentences for 15 minutes, then 3 sentences for 10, then 4 sentences for 5.');
    for (const lengths of UNLOCK_LENGTHS) expect(LENGTHS_LINE[lengths]).toMatch(/minutes/);
  });

  it('a way is offered in the App Store copy only once it is switched on; a test build offers every way', () => {
    // Sums are always there, and first.
    expect(waysOffered(false)[0]).toBe('sums');
    expect(waysOffered(true)).toEqual(WAY_IDS);
    for (const id of WAY_IDS) expect(waysOffered(false).includes(id)).toBe(id === DEFAULT_WAY || WAYS[id].launched);
    // As things stand: nothing but sums has been passed on a phone.
    expect(waysOffered(false)).toEqual(['sums']);
    // A way saved in a test build goes back to sums where it is not offered, and nothing else is touched.
    const chosen: Settings = { ...base, unlockWay: 'pushUps', unlockLengths: 'five' };
    expect(wayNotOffered(chosen, waysOffered(false))).toBe(true);
    expect(withoutUnofferedWay(chosen, waysOffered(false))).toEqual({ ...base, unlockLengths: 'five' });
    expect(wayNotOffered(chosen, waysOffered(true))).toBe(false);
    expect(withoutUnofferedWay(chosen, waysOffered(true))).toBe(chosen);
    expect(wayNotOffered(base, [])).toBe(true);
    expect(wayNotOffered(base, ['sums'])).toBe(false);
    // A way that needs an NFC reader is left out where there is none (an iPad), test build or not.
    expect(waysOffered(true, { nfc: false })).toEqual(WAY_IDS.filter((id) => WAYS[id].needs !== 'nfc'));
    expect(waysOffered(true, { nfc: false })).not.toContain('tag');
    expect(waysOffered(true, { nfc: true })).toContain('tag');
  });

  it('reads a saved copy without trusting it: an unknown way or length is the default, and defaults are not written down', () => {
    const plain = repairSettings({ ...base });
    expect('unlockWay' in plain).toBe(false);
    expect('unlockLengths' in plain).toBe(false);
    const odd = repairSettings({ ...base, unlockWay: 'cartwheels', unlockLengths: 'an hour' });
    expect('unlockWay' in odd).toBe(false);
    expect('unlockLengths' in odd).toBe(false);
    expect(repairSettings({ ...base, unlockWay: 'sums', unlockLengths: 'shorter' })).toEqual(plain);
    expect(repairSettings({ ...base, unlockLengths: 'five' }).unlockLengths).toBe('five');
    expect(lengthsOf({ unlockLengths: 'nonsense' as never })).toBe(DEFAULT_LENGTHS);
    expect(isWayId('toString')).toBe(false);
    expect(isWayId(undefined)).toBe(false);
  });

  it('unlock lengths other than the app\'s own need Pro, and go back when it does', () => {
    const five: Settings = { ...base, unlockLengths: 'five' };
    expect(choiceNeedsPro(five)).toBe(true);
    const back = withoutProChoices(five);
    expect('unlockLengths' in back).toBe(false);
    expect(back).toEqual(base);
    // Nothing else is touched, and nothing is changed when nothing needs Pro.
    expect(withoutProChoices(base)).toEqual(base);
  });
});

// The point of ways.ts: a new way is one entry, and the rest of the app
// follows it. A made-up way stands in for the next real one.
describe('a way plugged in', () => {
  const laps = 'laps' as WayId;
  const made: Way = {
    id: laps,
    name: 'Laps',
    inWords: 'laps',
    pro: true,
    launched: false,
    work: (n) => 2 + n,
    amount: (count) => (count === 1 ? '1 lap' : `${count} laps`),
    task: (count) => `walk ${count === 1 ? '1 lap' : `${count} laps`}`,
    taskInShort: 'walk laps',
    notNow: { charged: 'Laps are for when it is empty.', off: 'Laps are switched off.' },
  };
  const ways = WAYS as Record<string, Way>;
  beforeAll(() => {
    ways.laps = made;
  });
  afterAll(() => {
    delete ways.laps;
  });

  const chosen: Settings = { ...base, unlockWay: laps };

  it('is read back from a saved copy and sets what each unlock asks for', () => {
    expect(repairSettings({ ...chosen }).unlockWay).toBe('laps');
    expect(earnStep(chosen, 0)).toEqual({ way: 'laps', count: 2, minutes: 15 });
    expect(earnStep({ ...chosen, unlockLengths: 'ten' }, 3)).toEqual({ way: 'laps', count: 5, minutes: 10 });
  });

  it('is what the lock screen and its notification ask for', () => {
    expect(emptyCopy(chosen, 1).line).toBe('Walk 3 laps for 10 more minutes, or wait until it recharges at 6:00 AM.');
    const empty = monitorPlan(chosen, 1).shields.find((s) => s.id === 'empty');
    expect(empty?.copy.line).toContain('Walk 3 laps for 10 more minutes');
    expect(empty?.earn).toEqual({ way: 'laps', count: 3, minutes: 10 });
    expect(puzzleNotice(empty!.earn!).body).toBe('Tap to walk 3 laps for 10 more minutes.');
  });

  it('needs Pro when it says so, and goes back to sums without it, leaving free choices alone', () => {
    expect(choiceNeedsPro(chosen)).toBe(true);
    expect(wayOf(withoutProChoices(chosen)).id).toBe('sums');
    expect(emptyCopy(withoutProChoices(chosen), 0).line).toContain('Solve 3 sums for 15 more minutes');
    // A way that is free stays chosen.
    ways.laps = { ...made, pro: false };
    expect(choiceNeedsPro(chosen)).toBe(false);
    expect(withoutProChoices(chosen)).toEqual(chosen);
    expect(withoutProChoices({ ...chosen, unlockLengths: 'five' })).toEqual(chosen);
    ways.laps = made;
  });

  it('is offered in a test build at once, and in the App Store copy once it is switched on', () => {
    expect(waysOffered(true)).toContain('laps');
    expect(waysOffered(false)).not.toContain('laps');
    ways.laps = { ...made, launched: true };
    expect(waysOffered(false)).toContain('laps');
    ways.laps = made;
  });
});

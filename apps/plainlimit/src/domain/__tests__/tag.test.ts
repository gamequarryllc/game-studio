import { monitorPlan, puzzleNotice } from '../monitorPlan';
import { DEFAULT_SETTINGS, repairSettings } from '../settings';
import { emptyCopy } from '../shield';
import { cleanTagId, pairCheck, sameTag, scansFor, tagShort } from '../tag';
import type { Settings } from '../types';
import { WAYS, amountWords, choiceNeedsPro, earnStep, ladderWords, offerLine, practiceStep, wayOf, withoutProChoices } from '../ways';

const TAG = '04A1B2C3D4E5F6';
const base: Settings = { ...DEFAULT_SETTINGS, emptyLevel: 'work' };
const paired: Settings = { ...base, unlockWay: 'tag', tagId: TAG };

describe('a tag while it is "coming soon"', () => {
  it('can be seen but not chosen: a saved choice of it reads as sums, on the lock screen too', () => {
    expect(WAYS.tag.soon).toBe(true);
    expect(wayOf(paired).id).toBe('sums');
    expect(earnStep(paired, 0)).toEqual({ way: 'sums', count: 3, minutes: 15 });
    expect(emptyCopy(paired, 0).line).toMatch(/^Solve 3 sums/);
  });
});

// The tag as it will work once it launches: these run with "coming soon" lifted.
describe('a tag as a way to unlock', () => {
  const soon = WAYS.tag.soon;
  beforeAll(() => {
    (WAYS.tag as { soon?: boolean }).soon = false;
  });
  afterAll(() => {
    (WAYS.tag as { soon?: boolean }).soon = soon;
  });
  it('asks for one scan every time, and gives what any way gives', () => {
    expect([0, 1, 2, 9].map(() => scansFor())).toEqual([1, 1, 1, 1]);
    expect([0, 1, 2, 3].map((n) => earnStep(paired, n))).toEqual([
      { way: 'tag', count: 1, minutes: 15 },
      { way: 'tag', count: 1, minutes: 10 },
      { way: 'tag', count: 1, minutes: 5 },
      { way: 'tag', count: 1, minutes: 5 },
    ]);
    expect(offerLine(earnStep(paired, 0))).toBe('Scan your tag for 15 more minutes');
    expect(amountWords({ way: 'tag', count: 1 })).toBe('a scan of your tag');
    expect(ladderWords(paired)).toBe('A scan of your tag for 15 minutes, then 10, then 5.');
    expect(ladderWords({ ...paired, unlockLengths: 'five' })).toBe('A scan of your tag for 5 minutes, every time.');
    expect(practiceStep('tag')).toEqual({ way: 'tag', count: 1, minutes: 0 });
    expect(WAYS.tag.pro).toBe(true);
    expect(WAYS.tag.needs).toBe('nfc');
  });

  it('is what the lock screen and its notification ask for', () => {
    expect(emptyCopy(paired, 1).line).toBe('Scan your tag for 10 more minutes, or wait until it recharges at 6:00 AM.');
    const empty = monitorPlan(paired, 0).shields.find((s) => s.id === 'empty');
    expect(empty?.earn).toEqual({ way: 'tag', count: 1, minutes: 15 });
    expect(puzzleNotice(empty!.earn!).body).toBe('Tap to scan your tag for 15 more minutes.');
  });

  it('is no way to unlock without a tag paired: it reads as sums, on the lock screen too', () => {
    const none: Settings = { ...base, unlockWay: 'tag' };
    expect(wayOf(none).id).toBe('sums');
    expect(earnStep(none, 0)).toEqual({ way: 'sums', count: 3, minutes: 15 });
    expect(emptyCopy(none, 0).line).toContain('Solve 3 sums for 15 more minutes');
    expect(choiceNeedsPro(none)).toBe(false);
    // A saved copy says the same, and does not keep the way.
    expect('unlockWay' in repairSettings({ ...none })).toBe(false);
    expect(repairSettings({ ...paired })).toMatchObject({ unlockWay: 'tag', tagId: TAG });
    // A paired tag is kept while another way is in use, so it need not be paired again.
    expect(repairSettings({ ...base, tagId: TAG }).tagId).toBe(TAG);
    expect(repairSettings({ ...base, unlockWay: 'pause', tagId: 'not a tag' })).not.toHaveProperty('tagId');
  });

  it('needs Pro, and goes back to sums without it, keeping the tag', () => {
    expect(choiceNeedsPro(paired)).toBe(true);
    const back = withoutProChoices(paired);
    expect(wayOf(back).id).toBe('sums');
    expect(back.tagId).toBe(TAG);
  });

  it('keeps a tag by its serial number, however it is written, and nothing that is not one', () => {
    expect(cleanTagId('04a1b2c3d4e5f6')).toBe(TAG);
    expect(cleanTagId('04:A1:B2:C3:D4:E5:F6')).toBe(TAG);
    expect(cleanTagId(' 04 A1 B2 C3 ')).toBe('04A1B2C3');
    for (const not of ['', '04A1B2', '04A1B2C', 'ZZA1B2C3', '04A1B2C3D4E5F604A1B2C3', null, undefined, 7, {}]) expect(cleanTagId(not)).toBeNull();
    expect(tagShort(TAG)).toBe('D4E5F6');
    expect(tagShort('nonsense')).toBe('');
  });

  it('only the paired tag counts', () => {
    expect(sameTag('04a1b2c3d4e5f6', TAG)).toBe(true);
    expect(sameTag('04FFEEDDCCBBAA', TAG)).toBe(false);
    expect(sameTag(TAG, undefined)).toBe(false);
    expect(sameTag(undefined, undefined)).toBe(false);
    expect(sameTag('', '')).toBe(false);
  });

  it('a tag is paired only when it reads the same twice', () => {
    expect(pairCheck(TAG, '04a1b2c3d4e5f6')).toBe('same');
    // A bank card gives a new number each time.
    expect(pairCheck('08123456', '08654321')).toBe('different');
    expect(pairCheck(TAG, '')).toBe('different');
  });
});

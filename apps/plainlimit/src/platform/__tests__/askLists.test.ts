// Second thought's list and the one rule for loosening (domain/changes.ts):
// apps put on it are asked about at once, apps taken off wait for the next
// recharge, and setup's day or an emergency pass lets them go at once. Run
// against a fake of the Screen Time library, where a list is its apps' names;
// on a phone it is Apple's sealed picks, which only the phone can compare.
// (What the phone's cover then does can only be seen on a phone.)

import { ASK_ID, ASK_IDLE, ASK_OPEN, ASK_USE, ASK_WATCH } from '@/domain/askFirst';
import { ACTIVITY, TICKS_ACTIVITY, TOPUP_ACTIVITY } from '@/domain/monitorPlan';
import { KEPT_ACTIVITY, OVER_ACTIVITY } from '@/domain/tally';

interface Picks {
  applicationTokens: string[];
  categoryTokens: string[];
  webDomainTokens: string[];
  includeEntireCategory: boolean;
}

const LISTS = 'familyActivitySelectionIds';
const enc = (picks: Picks) => btoa(JSON.stringify(picks));
const dec = (token: string): Picks => JSON.parse(atob(token)) as Picks;
const NONE: Picks = { applicationTokens: [], categoryTokens: [], webDomainTokens: [], includeEntireCategory: false };

type Input = { activitySelectionId?: string; activitySelectionToken?: string };

function load() {
  const defaults = new Map<string, unknown>();
  /** Set on, the library gives no answer when asked to compare two lists handed to it. */
  const broken = { on: false };
  /** The apps the phone was told to take its cover off, call by call. */
  const uncovered: string[][] = [];
  const held = () => (defaults.get(LISTS) ?? {}) as Record<string, string>;
  const read = (input: Input): Picks => {
    if (input.activitySelectionId !== undefined) {
      const token = held()[input.activitySelectionId];
      return token ? dec(token) : NONE;
    }
    return input.activitySelectionToken ? dec(input.activitySelectionToken) : NONE;
  };
  // The native side sends "webdomainCount", not the "webDomainCount" its types promise.
  const meta = (picks: Picks) => ({ applicationCount: picks.applicationTokens.length, categoryCount: picks.categoryTokens.length, webdomainCount: picks.webDomainTokens.length, includeEntireCategory: picks.includeEntireCategory });
  const op = (each: (a: string[], b: string[]) => string[]) => (one: Input, two: Input) => {
    if (broken.on) return undefined;
    const a = read(one);
    const b = read(two);
    const out: Picks = { applicationTokens: each(a.applicationTokens, b.applicationTokens), categoryTokens: each(a.categoryTokens, b.categoryTokens), webDomainTokens: each(a.webDomainTokens, b.webDomainTokens), includeEntireCategory: false };
    return { familyActivitySelection: enc(out), ...meta(out) };
  };
  let mod: typeof import('../screenTime') | undefined;
  jest.isolateModules(() => {
    jest.doMock('react-native-device-activity', () => ({
      __esModule: true,
      isAvailable: () => true,
      UIBlurEffectStyle: { systemMaterialDark: 1 },
      userDefaultsSet: (key: string, value: unknown) => defaults.set(key, value),
      userDefaultsGet: (key: string) => defaults.get(key),
      userDefaultsRemove: (key: string) => defaults.delete(key),
      activitySelectionMetadata: (input: Input) => meta(read(input)),
      getFamilyActivitySelectionId: (id: string) => held()[id],
      intersection: op((a, b) => a.filter((x) => b.includes(x))),
      union: op((a, b) => [...new Set([...a, ...b])]),
      difference: op((a, b) => a.filter((x) => !b.includes(x))),
      unblockSelection: (input: Input) => {
        const picks = read(input);
        uncovered.push([...picks.applicationTokens, ...picks.categoryTokens].sort());
      },
    }));
    // A fresh copy per test needs require inside isolateModules.
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    mod = require('../screenTime');
  });
  const st = mod as typeof import('../screenTime');
  /** The apps (and categories) in one of the phone's lists, in order; null when there is no such list. */
  const list = (id: string) => (held()[id] ? [...dec(held()[id]).applicationTokens, ...dec(held()[id]).categoryTokens].sort() : null);
  /** Apple's picker as ✓ is tapped: it keeps the ticks under the list it was opened on, and no list at all for none. */
  const tick = (id: string, apps: string[], categories: string[] = []) => {
    const all = { ...held() };
    if (apps.length + categories.length === 0) delete all[id];
    else all[id] = enc({ ...NONE, applicationTokens: apps, categoryTokens: categories });
    defaults.set(LISTS, all);
  };
  /** What the picker was opened on. */
  let shown: string[] | null = null;
  /** Apple's list, opened and closed with these ticks. Returns how many the list as chosen holds. */
  const choose = (apps: string[], free = false, categories: string[] = []) => {
    st.askBefore();
    shown = list(st.ASK_PICK_ID);
    tick(st.ASK_PICK_ID, apps, categories);
    return st.askAfter(free);
  };
  return { st, list, tick, choose, broken, uncovered, shown: () => shown, problem: () => defaults.get('plainlimit_problem') };
}

/** Second thought on with Reels, TikTok and YouTube, chosen on setup's day. */
function settled() {
  const phone = load();
  expect(phone.choose(['Reels', 'TikTok', 'YouTube'], true)).toBe(3);
  phone.uncovered.length = 0;
  return phone;
}

/** A battery that starts after everything chosen so far. */
const later = () => Date.now() + 1;

beforeEach(() => {
  jest.useFakeTimers({ now: new Date(2026, 11, 1, 12, 0) });
});

afterEach(() => {
  jest.useRealTimers();
});

describe('Second thought\'s list', () => {
  it('keeps its own ids out of every activity\'s name, so the phone never takes a copy for a list with a screen of its own', () => {
    const { st } = load();
    const activities = [ASK_WATCH, ASK_OPEN, ASK_IDLE, ASK_USE, ACTIVITY, TICKS_ACTIVITY, TOPUP_ACTIVITY, KEPT_ACTIVITY, OVER_ACTIVITY, st.MORNING_WATCH];
    for (const id of [st.ASK_PICK_ID, st.ASK_NEXT_ID]) {
      expect(id).not.toBe(ASK_ID);
      for (const name of activities) expect(name.includes(id)).toBe(false);
    }
  });

  it('apps put on it are asked about at once, and nothing waits', () => {
    const { st, list, choose, uncovered, shown } = settled();
    expect(choose(['Reels', 'TikTok', 'YouTube', 'X'])).toBe(4);
    expect(shown()).toEqual(['Reels', 'TikTok', 'YouTube']);
    expect(list(ASK_ID)).toEqual(['Reels', 'TikTok', 'X', 'YouTube']);
    expect(list(st.ASK_NEXT_ID)).toBeNull();
    expect(list(st.ASK_PICK_ID)).toBeNull();
    expect(uncovered).toEqual([]);
    expect(st.askLeaving()).toBeNull();
  });

  it('an app taken off stays on until the next recharge; the picker shows the list as chosen meanwhile', () => {
    const { st, list, choose, uncovered, shown } = settled();
    expect(choose(['Reels', 'YouTube'])).toBe(2);
    expect(list(ASK_ID)).toEqual(['Reels', 'TikTok', 'YouTube']);
    expect(list(st.ASK_NEXT_ID)).toEqual(['Reels', 'YouTube']);
    expect(uncovered).toEqual([]);
    expect(st.askLeaving()).toEqual({ count: 1, all: false });
    // Opened again, the picker shows what was chosen, not what is asked about today.
    expect(choose(['Reels', 'YouTube', 'X'])).toBe(3);
    expect(shown()).toEqual(['Reels', 'YouTube']);
    // X is asked about at once; TikTok still waits to leave.
    expect(list(ASK_ID)).toEqual(['Reels', 'TikTok', 'X', 'YouTube']);
    expect(list(st.ASK_NEXT_ID)).toEqual(['Reels', 'X', 'YouTube']);
  });

  it('putting the app back before the recharge leaves nothing waiting', () => {
    const { st, list, choose } = settled();
    choose(['Reels']);
    expect(st.askLeaving()).toEqual({ count: 2, all: false });
    choose(['Reels', 'TikTok', 'YouTube']);
    expect(list(ASK_ID)).toEqual(['Reels', 'TikTok', 'YouTube']);
    expect(list(st.ASK_NEXT_ID)).toBeNull();
    expect(st.askLeaving()).toBeNull();
    expect(st.startWaitingAsk(later())).toBe(false);
  });

  it('the recharge starts the waiting list, and the apps leaving come off the phone\'s cover', () => {
    const { st, list, choose, uncovered } = settled();
    choose(['Reels']);
    // The battery the choice was made in: nothing starts.
    expect(st.startWaitingAsk(Date.now() - 60_000)).toBe(false);
    expect(list(ASK_ID)).toEqual(['Reels', 'TikTok', 'YouTube']);
    jest.advanceTimersByTime(60_000);
    expect(st.startWaitingAsk(Date.now())).toBe(true);
    expect(list(ASK_ID)).toEqual(['Reels']);
    expect(list(st.ASK_NEXT_ID)).toBeNull();
    expect(uncovered).toEqual([['TikTok', 'YouTube']]);
    expect(st.askLeaving()).toBeNull();
    // Once only.
    expect(st.startWaitingAsk(later())).toBe(false);
  });

  it('on a free day (setup\'s, or a pass running) an app taken off goes at once, and comes off the cover', () => {
    const { st, list, choose, uncovered } = settled();
    expect(choose(['Reels'], true)).toBe(1);
    expect(list(ASK_ID)).toEqual(['Reels']);
    expect(list(st.ASK_NEXT_ID)).toBeNull();
    expect(uncovered).toEqual([['TikTok', 'YouTube']]);
    expect(st.startWaitingAsk(later())).toBe(false);
  });

  it('an emergency pass starts whatever waits, whenever it was chosen', () => {
    const { st, list, choose, uncovered } = settled();
    choose(['YouTube']);
    expect(st.startWaitingAsk()).toBe(true);
    expect(list(ASK_ID)).toEqual(['YouTube']);
    expect(uncovered).toEqual([['Reels', 'TikTok']]);
  });

  it('a choice of no apps waits too: today\'s stay, the picker opens empty, and the recharge takes them all off', () => {
    const { st, list, choose, uncovered, shown } = settled();
    expect(choose([])).toBe(0);
    expect(list(ASK_ID)).toEqual(['Reels', 'TikTok', 'YouTube']);
    expect(st.askLeaving()).toEqual({ count: 3, all: true });
    choose([]);
    expect(shown()).toBeNull();
    expect(st.startWaitingAsk(later())).toBe(true);
    expect(list(ASK_ID)).toBeNull();
    expect(uncovered).toEqual([['Reels', 'TikTok', 'YouTube']]);
    expect(st.askLeaving()).toBeNull();
  });

  it('switched back on, a waiting choice of none is dropped and today\'s apps stay', () => {
    const { st, list, choose } = settled();
    choose([]);
    st.keepAskList();
    expect(st.askLeaving()).toBeNull();
    expect(st.startWaitingAsk(later())).toBe(false);
    expect(list(ASK_ID)).toEqual(['Reels', 'TikTok', 'YouTube']);
  });

  it('a whole category counts as much as an app: taken off, it waits; a list of categories alone is kept', () => {
    const phone = load();
    expect(phone.choose([], true, ['Games', 'Social'])).toBe(2);
    expect(phone.list(ASK_ID)).toEqual(['Games', 'Social']);
    expect(phone.choose([], false, ['Social'])).toBe(1);
    expect(phone.list(ASK_ID)).toEqual(['Games', 'Social']);
    expect(phone.list(phone.st.ASK_NEXT_ID)).toEqual(['Social']);
    expect(phone.st.askLeaving()).toEqual({ count: 1, all: false });
    expect(phone.st.startWaitingAsk(later())).toBe(true);
    expect(phone.list(ASK_ID)).toEqual(['Social']);
    expect(phone.uncovered).toEqual([['Games']]);
  });

  it('a phone that can\'t compare the lists takes the choice as made, and says so in the readout', () => {
    const { st, list, choose, broken, uncovered, problem } = settled();
    broken.on = true;
    expect(choose(['Reels'])).toBe(1);
    expect(list(ASK_ID)).toEqual(['Reels']);
    expect(list(st.ASK_NEXT_ID)).toBeNull();
    expect(String(problem())).toContain('the waiting rule');
    // Which apps left can't be told either: the old list's cover comes off whole, for the store to cover the new list.
    expect(uncovered).toEqual([['Reels', 'TikTok', 'YouTube']]);
  });
});

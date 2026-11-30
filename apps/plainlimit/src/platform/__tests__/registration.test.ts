// Registering the day against a fake of the Screen Time library that acts the
// way the phone does where it matters here: registering an activity that is
// already running ends its stretch first (the phone reports an end for it),
// stopping one that runs reports an end too, and each end runs the actions
// the app left for it, unless an action's "never before" time has not come.
// The covers are one switch, up or down.

import { KEPT_ACTIVITIES, OVER_ACTIVITIES, TOPUP_ACTIVITY, ACTIVITY } from '@/domain/monitorPlan';
import { DEFAULT_SETTINGS } from '@/domain/settings';
import { KEPT_MINUTES, RUNGS_PER_ACTIVITY } from '@/domain/tally';
import type { Settings } from '@/domain/types';

interface FakeAction {
  type: string;
  activityNames?: string[];
  neverTriggerBefore?: Date;
}

const LISTS = 'familyActivitySelectionIds';
const enc = (apps: string[]) => btoa(JSON.stringify({ applicationTokens: apps, categoryTokens: [], webDomainTokens: [], includeEntireCategory: true }));
const appsIn = (token: string | undefined): string[] => (token ? (JSON.parse(atob(token)) as { applicationTokens: string[] }).applicationTokens : []);

function load(essentials: string[] = []) {
  const defaults = new Map<string, unknown>();
  const actions = new Map<string, FakeAction[]>();
  const running = new Map<string, { eventName: string }[]>();
  const phone = { covered: false, ends: [] as string[] };
  if (essentials.length > 0) defaults.set(LISTS, { plkeep: enc(essentials) });
  const held = () => (defaults.get(LISTS) ?? {}) as Record<string, string>;

  const run = (activity: string, callback: string) => {
    for (const action of actions.get(`actions_for_${activity}_${callback}`) ?? []) {
      if (action.neverTriggerBefore && Date.now() < action.neverTriggerBefore.getTime()) continue;
      if (action.type === 'enableBlockAllMode') phone.covered = true;
      if (action.type === 'disableBlockAllMode') phone.covered = false;
      if (action.type === 'stopMonitoring') stop(action.activityNames ?? []);
    }
  };
  const end = (activity: string) => {
    phone.ends.push(activity);
    run(activity, 'intervalDidEnd');
  };
  function stop(names: string[]) {
    for (const name of names) {
      if (!running.delete(name)) continue;
      end(name);
    }
  }

  let mod: typeof import('../screenTime') | undefined;
  jest.isolateModules(() => {
    const known: Record<string, unknown> = {
      __esModule: true,
      isAvailable: () => true,
      AuthorizationStatus: { approved: 2, denied: 1, notDetermined: 0 },
      getAuthorizationStatus: () => 2,
      UIBlurEffectStyle: { systemMaterialDark: 1 },
      userDefaultsSet: (key: string, value: unknown) => defaults.set(key, value),
      userDefaultsGet: (key: string) => defaults.get(key),
      userDefaultsRemove: (key: string) => defaults.delete(key),
      userDefaultsClearWithPrefix: (prefix: string) => {
        for (const key of [...defaults.keys()]) if (key.startsWith(prefix)) defaults.delete(key);
        for (const key of [...actions.keys()]) if (key.startsWith(prefix)) actions.delete(key);
      },
      getFamilyActivitySelectionId: (id: string) => held()[id],
      activitySelectionMetadata: (input: { activitySelectionId?: string; activitySelectionToken?: string }) => {
        const apps = appsIn(input.activitySelectionId !== undefined ? held()[input.activitySelectionId] : input.activitySelectionToken);
        return { applicationCount: apps.length, categoryCount: 0, webdomainCount: 0, includeEntireCategory: true };
      },
      configureActions: ({ activityName, callbackName, eventName, actions: list }: { activityName: string; callbackName: string; eventName?: string; actions: FakeAction[] }) => {
        actions.set(eventName ? `actions_for_${activityName}_${callbackName}_${eventName}` : `actions_for_${activityName}_${callbackName}`, list);
      },
      startMonitoring: async (name: string, _schedule: unknown, events: { eventName: string }[]) => {
        if (running.has(name)) {
          running.delete(name);
          end(name);
        }
        running.set(name, events);
        run(name, 'intervalDidStart');
      },
      stopMonitoring: (names?: string[]) => stop(names ?? [...running.keys()]),
      getActivities: () => [...running.keys()],
      getEvents: () => [],
      enableBlockAllMode: () => {
        phone.covered = true;
      },
      disableBlockAllMode: () => {
        phone.covered = false;
      },
    };
    // Anything else the app calls (shields, the list kept open) changes nothing this fake keeps track of.
    jest.doMock('react-native-device-activity', () => new Proxy(known, { get: (target, key: string) => (key in target ? target[key] : () => undefined) }));
    // A fresh copy per test needs require inside isolateModules.
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    mod = require('../screenTime');
  });
  return { st: mod as typeof import('../screenTime'), phone, running, actions, end, stop, defaults };
}

const settings = (over: Partial<Settings> = {}): Settings => ({ ...DEFAULT_SETTINGS, allowed: [...DEFAULT_SETTINGS.allowed], goalMinutes: 150, ...over });
/** 29 November 2026, at a time of the evening. */
const at = (hour: number, minute: number, second = 0) => new Date(2026, 10, 29, hour, minute, second);

beforeEach(() => {
  jest.useFakeTimers();
});
afterEach(() => {
  jest.useRealTimers();
});

describe('an emergency pass and the day registered again while it runs (29 November, build 180)', () => {
  it('keeps the apps open: the pass\'s own timer runs on, and covers them when its time is up', async () => {
    const { st, phone, running, end } = load();
    jest.setSystemTime(at(22, 5));
    expect(await st.applyPlan(settings(), 0)).toBe(true);
    // The battery ran out at 11:01 and the covers went up.
    jest.setSystemTime(at(23, 1, 19));
    st.coverEmptyNow(settings(), 0);
    expect(phone.covered).toBe(true);
    // The pass: everything opens for 15 minutes.
    jest.setSystemTime(at(23, 1, 55));
    await st.grantExtraTime(at(23, 16, 55), settings(), 0, new Date());
    expect(phone.covered).toBe(false);
    expect(running.has(TOPUP_ACTIVITY)).toBe(true);
    // A waiting essential joins with the pass, so the day is registered again. On build 180 that stopped
    // the pass's timer from the day's own end, and the timer's end put the covers straight back.
    jest.setSystemTime(at(23, 1, 57));
    expect(await st.applyPlan(settings(), 0)).toBe(true);
    expect(phone.ends).toContain(ACTIVITY);
    expect(phone.covered).toBe(false);
    expect(running.has(TOPUP_ACTIVITY)).toBe(true);
    // At 11:16 the phone ends the pass's stretch: the covers go up.
    jest.setSystemTime(at(23, 16, 0));
    running.delete(TOPUP_ACTIVITY);
    end(TOPUP_ACTIVITY);
    expect(phone.covered).toBe(true);
  });

  it('an end the phone reports before the pass is over covers nothing', async () => {
    const { st, phone, stop } = load();
    jest.setSystemTime(at(22, 5));
    await st.applyPlan(settings(), 0);
    jest.setSystemTime(at(23, 1, 55));
    await st.grantExtraTime(at(23, 16, 55), settings(), 0, new Date());
    jest.setSystemTime(at(23, 2, 43));
    stop([TOPUP_ACTIVITY]);
    expect(phone.covered).toBe(false);
  });

  it('with no earned time running, the day\'s end still stops the timer at once', async () => {
    const { st, actions } = load();
    jest.setSystemTime(at(22, 5));
    await st.applyPlan(settings(), 0);
    const atEnd = actions.get(`actions_for_${ACTIVITY}_intervalDidEnd`) ?? [];
    const stopIt = atEnd.find((a) => a.type === 'stopMonitoring');
    expect(stopIt?.activityNames).toEqual([TOPUP_ACTIVITY]);
    expect(stopIt?.neverTriggerBefore).toBeUndefined();
    // ...and while earned time runs, not before it is over.
    jest.setSystemTime(at(23, 1, 55));
    await st.grantExtraTime(at(23, 16, 55), settings(), 0, new Date());
    await st.applyPlan(settings(), 0);
    const during = (actions.get(`actions_for_${ACTIVITY}_intervalDidEnd`) ?? []).find((a) => a.type === 'stopMonitoring');
    expect(during?.neverTriggerBefore?.getTime()).toBe(at(23, 16, 55).getTime());
  });
});

describe("the essentials' ladder on the phone", () => {
  it('goes to two timers each, no more rungs to one than it is trusted with, and every rung once', async () => {
    const { st, running } = load(['Maps', 'Messages']);
    jest.setSystemTime(at(9, 0));
    expect(await st.applyPlan(settings(), 0)).toBe(true);
    for (const timers of [KEPT_ACTIVITIES, OVER_ACTIVITIES]) {
      const names: string[] = [];
      for (const activity of timers) {
        const events = running.get(activity) ?? [];
        expect(events.length).toBeGreaterThan(0);
        expect(events.length).toBeLessThanOrEqual(RUNGS_PER_ACTIVITY);
        names.push(...events.map((e) => e.eventName));
      }
      expect(names).toHaveLength(KEPT_MINUTES.length);
      expect(new Set(names).size).toBe(KEPT_MINUTES.length);
    }
    // Registered with them, so the day is not registered again for the ladder on the next start.
    expect(st.ladderOutOfDate()).toBe(false);
  });

  it('a day registered by an earlier build, with the old ladder, is registered again once', async () => {
    const { st, defaults } = load(['Maps']);
    jest.setSystemTime(at(9, 0));
    await st.applyPlan(settings(), 0);
    defaults.delete('plainlimit_ladder');
    expect(st.ladderOutOfDate()).toBe(true);
    // Not before it has the new way of counting at all, nor with no essentials (no ladder then).
    const plain = load();
    await plain.st.applyPlan(settings(), 0);
    plain.defaults.delete('plainlimit_ladder');
    expect(plain.st.ladderOutOfDate()).toBe(false);
  });

  it('without essentials, no ladder is registered', async () => {
    const { st, running } = load();
    jest.setSystemTime(at(9, 0));
    await st.applyPlan(settings(), 0);
    for (const activity of [...KEPT_ACTIVITIES, ...OVER_ACTIVITIES]) expect(running.has(activity)).toBe(false);
  });
});

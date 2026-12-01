// The Second thought list against a fake of the Screen Time library, to check
// exactly what the phone is asked to do after a sum: which timers, what each
// one does when it fires, and that the list is only uncovered once the phone
// holds what covers it again. (Whether the phone then keeps its word can only
// be seen on a phone.)

import { ASK_ID, ASK_IDLE, ASK_OPEN, ASK_USE, ASK_WATCH, IDLE_MINUTES, IDLE_SPAN_MINUTES, USE_CAP_MINUTES, type AskFirst } from '@/domain/askFirst';

interface Registration {
  schedule: { intervalStart: { hour: number; minute: number }; intervalEnd: { hour: number; minute: number }; repeats: boolean };
  events: { eventName: string; familyActivitySelection: string; threshold: { hour: number; minute: number; second: number }; includesPastActivity: boolean }[];
}

interface FakePhone {
  held: Map<string, Registration>;
  actions: Map<string, unknown[]>;
  defaults: Map<string, unknown>;
  /** Every change to the list's cover and timers, in order. */
  log: string[];
  /** Timers the phone refuses to take. */
  refuses: Set<string>;
  picked: number;
}

function load() {
  const phone: FakePhone = { held: new Map(), actions: new Map(), defaults: new Map(), log: [], refuses: new Set(), picked: 2 };
  let mod: typeof import('../askFirst') | undefined;
  jest.isolateModules(() => {
    jest.doMock('react-native-device-activity', () => ({
      __esModule: true,
      isAvailable: () => true,
      UIBlurEffectStyle: { systemMaterialDark: 1 },
      activitySelectionMetadata: () => (phone.picked > 0 ? { applicationCount: phone.picked, categoryCount: 0, webDomainCount: 0 } : null),
      getFamilyActivitySelectionId: (id: string) => (phone.picked > 0 ? `token-of-${id}` : undefined),
      getActivities: () => [...phone.held.keys()],
      stopMonitoring: (names: string[]) => {
        phone.log.push(`stop ${names.join(',')}`);
        for (const name of names) phone.held.delete(name);
      },
      startMonitoring: async (name: string, schedule: Registration['schedule'], events: Registration['events']) => {
        if (phone.refuses.has(name)) throw new Error('refused');
        phone.log.push(`start ${name}`);
        phone.held.set(name, { schedule, events });
      },
      configureActions: ({ activityName, callbackName, eventName, actions }: { activityName: string; callbackName: string; eventName?: string; actions: unknown[] }) => {
        phone.actions.set(eventName ? `${activityName}_${callbackName}_${eventName}` : `${activityName}_${callbackName}`, actions);
      },
      blockSelection: () => phone.log.push('cover'),
      unblockSelection: (selection?: { activitySelectionId?: string }) => phone.log.push(selection?.activitySelectionId === 'plainlimit-tapped' ? 'uncover tapped' : 'uncover'),
      userDefaultsSet: (key: string, value: unknown) => phone.defaults.set(key, value),
      userDefaultsGet: (key: string) => phone.defaults.get(key),
      userDefaultsRemove: (key: string) => phone.defaults.delete(key),
      userDefaultsClearWithPrefix: (prefix: string) => {
        for (const key of [...phone.defaults.keys()]) if (key.startsWith(prefix)) phone.defaults.delete(key);
      },
    }));
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    mod = require('../askFirst');
  });
  return { phone, ask: mod as typeof import('../askFirst') };
}

const minute = 60_000;
const minuteOfDay = (clock: { hour: number; minute: number }) => clock.hour * 60 + clock.minute;
const COVER_AGAIN = [
  { type: 'blockSelection', familyActivitySelectionId: ASK_ID },
  { type: 'stopMonitoring', activityNames: [ASK_OPEN, ASK_IDLE, ASK_USE] },
];
const now = new Date(2026, 10, 22, 14, 3, 20);
const recharge = new Date(2026, 10, 23, 6, 0).getTime();
const minutes: AskFirst = { on: true, openMinutes: 10 };
const inUse: AskFirst = { on: true, openMinutes: 10, whileInUse: true };

describe('after a sum, with minutes chosen', () => {
  it('opens for those minutes on one timer, as before', async () => {
    const { phone, ask } = load();
    const open = await ask.openAsk(minutes, recharge, now);
    expect(open).toEqual({ until: new Date(2026, 10, 22, 14, 14), inUse: false, justTapped: false });
    expect([...phone.held.keys()]).toEqual([ASK_OPEN]);
    const timer = phone.held.get(ASK_OPEN) as Registration;
    expect(timer.schedule).toEqual({ intervalStart: { hour: 13, minute: 58 }, intervalEnd: { hour: 14, minute: 14 }, repeats: true });
    expect(timer.events).toEqual([]);
    expect(phone.actions.get(`${ASK_OPEN}_intervalDidEnd`)).toEqual(COVER_AGAIN);
    // Uncovered last, once the phone holds the timer.
    expect(phone.log[phone.log.length - 1]).toBe('uncover');
    expect(phone.log.indexOf(`start ${ASK_OPEN}`)).toBeLessThan(phone.log.indexOf('uncover'));
    expect(ask.askOpenUntil(now.getTime() + minute)).toBe(new Date(2026, 10, 22, 14, 14).getTime());
    expect(ask.askOpenUntil(new Date(2026, 10, 22, 14, 15).getTime())).toBe(0);
  });

  it('stays covered if the phone does not take the timer', async () => {
    for (const choice of [minutes, inUse]) {
      const { phone, ask } = load();
      phone.refuses.add(ASK_OPEN);
      expect(await ask.openAsk(choice, recharge, now)).toBeNull();
      expect(phone.log).not.toContain('uncover');
      // ...and nothing is left running.
      expect([...phone.held.keys()]).toEqual([]);
    }
  });
});

describe('after a sum, with "Until I leave it"', () => {
  it('opens for an hour at most, on a timer that has already begun', async () => {
    const { phone, ask } = load();
    const open = await ask.openAsk(inUse, recharge, now);
    expect(open).toEqual({ until: new Date(2026, 10, 22, 15, 4), inUse: true, justTapped: false });
    const cap = phone.held.get(ASK_OPEN) as Registration;
    expect(cap.schedule).toEqual({ intervalStart: { hour: 14, minute: 2 }, intervalEnd: { hour: 15, minute: 4 }, repeats: true });
    expect(phone.actions.get(`${ASK_OPEN}_intervalDidEnd`)).toEqual(COVER_AGAIN);
  });

  it('covers it again when a timer STARTS two to three minutes on, and nothing is done when one ends', async () => {
    const { phone, ask } = load();
    await ask.openAsk(inUse, recharge, now);
    const idle = phone.held.get(ASK_IDLE) as Registration;
    expect(idle.schedule.intervalStart).toEqual({ hour: 14, minute: 6 });
    expect((minuteOfDay(idle.schedule.intervalEnd) - minuteOfDay(idle.schedule.intervalStart) + 1440) % 1440).toBe(IDLE_SPAN_MINUTES);
    expect(idle.schedule.repeats).toBe(false);
    expect(idle.events).toEqual([]);
    expect(phone.actions.get(`${ASK_IDLE}_intervalDidStart`)).toEqual(COVER_AGAIN);
    // Stopping a running timer is reported as its end: an end must cover nothing, or putting the timer off would.
    expect(phone.actions.has(`${ASK_IDLE}_intervalDidEnd`)).toBe(false);
    expect(phone.actions.has(`${ASK_USE}_intervalDidEnd`)).toBe(false);
  });

  it('puts that timer off at every minute of use, from the sum on, for an hour of use', async () => {
    const { phone, ask } = load();
    await ask.openAsk(inUse, recharge, now);
    const used = phone.held.get(ASK_USE) as Registration;
    expect(used.schedule).toEqual({ intervalStart: { hour: 14, minute: 2 }, intervalEnd: { hour: 15, minute: 4 }, repeats: true });
    expect(used.events).toHaveLength(USE_CAP_MINUTES);
    expect(used.events[0]).toEqual({ eventName: 'use01', familyActivitySelection: `token-of-${ASK_ID}`, threshold: { hour: 0, minute: 1, second: 0 }, includesPastActivity: false });
    expect(used.events[USE_CAP_MINUTES - 1]).toMatchObject({ eventName: 'use60', threshold: { hour: 1, minute: 0, second: 0 }, includesPastActivity: false });
    for (const event of used.events) {
      expect(phone.actions.get(`${ASK_USE}_eventDidReachThreshold_${event.eventName}`)).toEqual([
        { type: 'stopMonitoring', activityNames: [ASK_IDLE] },
        { type: 'startMonitoring', activityName: ASK_IDLE, deviceActivityEvents: [], intervalStartDelayMs: IDLE_MINUTES * minute, intervalEndDelayMs: (IDLE_MINUTES + IDLE_SPAN_MINUTES) * minute },
      ]);
    }
  });

  it('only uncovers once the phone holds all three timers', async () => {
    const { phone, ask } = load();
    await ask.openAsk(inUse, recharge, now);
    expect([...phone.held.keys()].sort()).toEqual([ASK_IDLE, ASK_OPEN, ASK_USE].sort());
    expect(phone.log.filter((line) => line === 'uncover')).toHaveLength(1);
    expect(phone.log[phone.log.length - 1]).toBe('uncover');
  });

  it('knows the list is covered again once the phone has stopped the timers, though the hour is not up', async () => {
    const { phone, ask } = load();
    await ask.openAsk(inUse, recharge, now);
    const soon = now.getTime() + 5 * minute;
    expect(ask.askOpenUntil(soon)).toBe(new Date(2026, 10, 22, 15, 4).getTime());
    // What the phone's extension does when the unused timer starts.
    for (const name of [ASK_OPEN, ASK_IDLE, ASK_USE]) phone.held.delete(name);
    expect(ask.askOpenUntil(soon)).toBe(0);
    // So the cover goes back on if the app took every cover off meanwhile.
    phone.log.length = 0;
    ask.coverAskAgain(inUse);
    expect(phone.log).toEqual(['cover']);
  });

  it('opens for the chosen minutes instead if the phone refuses the timers that put it off', async () => {
    for (const refused of [ASK_IDLE, ASK_USE]) {
      const { phone, ask } = load();
      phone.refuses.add(refused);
      const open = await ask.openAsk(inUse, recharge, now);
      expect(open).toEqual({ until: new Date(2026, 10, 22, 14, 14), inUse: false, justTapped: false });
      expect([...phone.held.keys()]).toEqual([ASK_OPEN]);
      expect((phone.held.get(ASK_OPEN) as Registration).schedule.intervalStart).toEqual({ hour: 13, minute: 58 });
    }
  });

  it('a new sum starts every timer afresh', async () => {
    const { phone, ask } = load();
    await ask.openAsk(inUse, recharge, now);
    phone.log.length = 0;
    await ask.openAsk(minutes, recharge, new Date(now.getTime() + 5 * minute));
    expect(phone.log[0]).toBe(`stop ${[ASK_OPEN, ASK_IDLE, ASK_USE].join(',')}`);
    expect([...phone.held.keys()]).toEqual([ASK_OPEN]);
  });
});

describe('turning the list off', () => {
  it('stops every timer and takes the cover away', async () => {
    const { phone, ask } = load();
    await ask.openAsk(inUse, recharge, now);
    phone.held.set(ASK_WATCH, { schedule: { intervalStart: { hour: 0, minute: 0 }, intervalEnd: { hour: 23, minute: 59 }, repeats: true }, events: [] });
    await ask.applyAskFirst({ ...inUse, on: false }, { empty: false, recharge: '6:00 AM' });
    expect([...phone.held.keys()]).toEqual([]);
    expect(phone.log[phone.log.length - 1]).toBe('uncover');
    expect(ask.askOpenUntil(now.getTime() + minute)).toBe(0);
  });

  it('writes the covering screen for the choice made', async () => {
    const { phone, ask } = load();
    await ask.applyAskFirst(inUse, { empty: false, recharge: '6:00 AM' });
    const look = phone.defaults.get(`shieldConfigurationForSelection_${ASK_ID}`) as { subtitle: string };
    expect(look.subtitle).toContain('stays open until you leave it');
    await ask.applyAskFirst(minutes, { empty: false, recharge: '6:00 AM' });
    expect((phone.defaults.get(`shieldConfigurationForSelection_${ASK_ID}`) as { subtitle: string }).subtitle).toContain('opens for 10 minutes');
  });
});

describe('without Pro (the store says the list may not run)', () => {
  it('counts as off whatever its switch says: the cover and screen come off and nothing puts them back', async () => {
    const { phone, ask } = load();
    await ask.applyAskFirst(minutes, { empty: false, recharge: '6:00 AM' });
    expect(phone.log).toContain('cover');
    expect(ask.askActive(minutes)).toBe(true);
    ask.allowAskFirst(false);
    expect(ask.askActive(minutes)).toBe(false);
    expect(ask.askCoverActions(minutes)).toEqual([]);
    phone.log.length = 0;
    await ask.applyAskFirst(minutes, { empty: false, recharge: '6:00 AM' });
    expect([...phone.held.keys()]).toEqual([]);
    expect(phone.log[phone.log.length - 1]).toBe('uncover');
    expect(phone.defaults.has(`shieldConfigurationForSelection_${ASK_ID}`)).toBe(false);
    ask.coverAskAgain(minutes);
    expect(phone.log).not.toContain('cover');
  });

  it('runs again as it was once Pro is back', async () => {
    const { phone, ask } = load();
    ask.allowAskFirst(false);
    await ask.applyAskFirst(minutes, { empty: false, recharge: '6:00 AM' });
    expect(phone.log).not.toContain('cover');
    ask.allowAskFirst(true);
    await ask.applyAskFirst(minutes, { empty: false, recharge: '6:00 AM' });
    expect(phone.log[phone.log.length - 1]).toBe('cover');
    expect(phone.held.has(ASK_WATCH)).toBe(true);
  });
});

describe('one app at a time', () => {
  const tapped = (phone: FakePhone, at: number) => phone.defaults.set('plainlimit_tappedAt', at);

  it('opens only the app whose lock screen was tapped, and uses the tap once', async () => {
    const { phone, ask } = load();
    tapped(phone, now.getTime() - 20_000);
    expect(ask.opensJustTapped(minutes, now.getTime())).toBe(true);
    const open = await ask.openAsk(minutes, recharge, now);
    expect(open?.justTapped).toBe(true);
    expect(phone.log[phone.log.length - 1]).toBe('uncover tapped');
    expect(phone.log).not.toContain('uncover');
    // A later sum with no new tap opens the whole list.
    expect(phone.defaults.has('plainlimit_tappedAt')).toBe(false);
    const again = await ask.openAsk(minutes, recharge, new Date(now.getTime() + minute));
    expect(again?.justTapped).toBe(false);
    expect(phone.log[phone.log.length - 1]).toBe('uncover');
  });

  it('opens the whole list with "the whole list" chosen, for a tap from long ago, and for an emergency pass', async () => {
    for (const [choice, at, whole] of [
      [{ ...minutes, wholeList: true }, now.getTime() - 20_000, false],
      [minutes, now.getTime() - 11 * minute, false],
      [minutes, now.getTime() - 20_000, true],
    ] as const) {
      const { phone, ask } = load();
      tapped(phone, at);
      const open = await ask.openAsk(choice, recharge, now, whole);
      expect(open?.justTapped).toBe(false);
      expect(phone.log[phone.log.length - 1]).toBe('uncover');
    }
  });

  it('the lock screen button has the phone note the tap, the whole list chosen or not (each app counts its own opens)', async () => {
    for (const [choice, notes] of [
      [minutes, true],
      [{ ...minutes, wholeList: true }, true],
    ] as const) {
      const { phone, ask } = load();
      await ask.applyAskFirst(choice, { empty: false, recharge: '6:00 AM' });
      const buttons = phone.defaults.get(`shieldActionsForSelection_${ASK_ID}`) as { secondary: { actions: { type: string; selectionId?: string }[] } };
      const types = buttons.secondary.actions.map((a) => a.type);
      expect(types.includes('plainlimitNoteTapped')).toBe(notes);
      expect(types[types.length - 1]).toBe('sendNotification');
      if (notes) expect(buttons.secondary.actions[0].selectionId).toBe(ask.TAPPED_ID);
    }
  });
});

describe('each app counts its own opens', () => {
  const tapped = (phone: FakePhone, at: number) => phone.defaults.set('plainlimit_tappedAt', at);

  it('names the app tapped by a short name made from the phone\'s note of it, the same each time', () => {
    const { phone, ask } = load();
    expect(ask.tappedKey(now.getTime())).toBe('list');
    tapped(phone, now.getTime() - 20_000);
    const key = ask.tappedKey(now.getTime());
    expect(key).toBe(`app-${ask.shortHash(`token-of-${ask.TAPPED_ID}`)}`);
    expect(ask.tappedKey(now.getTime() + 1000)).toBe(key);
    // A tap from long ago is not the one the sum is for.
    expect(ask.tappedKey(now.getTime() + 11 * minute)).toBe('list');
  });

  it('makes short names that differ from app to app', () => {
    const { ask } = load();
    expect(ask.shortHash('a')).toMatch(/^[0-9a-f]{8}$/);
    expect(ask.shortHash('token one')).toBe(ask.shortHash('token one'));
    expect(ask.shortHash('token one')).not.toBe(ask.shortHash('token two'));
  });

  it('uses the tap up with the whole list too, so a later sum counts as the list\'s', async () => {
    const { phone, ask } = load();
    tapped(phone, now.getTime() - 20_000);
    await ask.openAsk({ ...minutes, wholeList: true }, recharge, now);
    expect(phone.defaults.has('plainlimit_tappedAt')).toBe(false);
  });
});

describe('when the list was covered again, for the rest after use', () => {
  it('is the end the phone was given for a number of minutes, and nothing while it is open', async () => {
    const { ask } = load();
    await ask.openAsk(minutes, recharge, now);
    const end = new Date(2026, 10, 22, 14, 14).getTime();
    expect(ask.askClosedAt(end - minute)).toBe(0);
    expect(ask.askClosedAt(end + 5 * minute)).toBe(end);
  });

  it('is when the phone saw the list go unused, for "Until I leave it"', async () => {
    const { phone, ask } = load();
    await ask.openAsk(inUse, recharge, now);
    const opened = phone.defaults.get('plainlimit_ask_opened_at') as number;
    const left = opened + 25 * minute;
    // The phone covered it again by itself, and stopped the timers as it did.
    phone.held.delete(ASK_OPEN);
    phone.defaults.set(`events_${ASK_IDLE}_intervalDidStart`, left);
    expect(ask.askClosedAt(left + minute)).toBe(left);
  });
});

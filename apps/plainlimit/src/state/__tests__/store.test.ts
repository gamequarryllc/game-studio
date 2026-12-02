// The store against a fake of the one file that talks to Apple's Screen Time,
// so the phone-only paths (counting problems, locked settings, held locks, a
// phone that throws) can be checked without a phone.

type Fake = Record<string, jest.Mock | boolean>;

/** A phone that is counting and fine, with every call recorded. Tests change what they need. */
function fakePhone(): Fake {
  return {
    // So the store's "import * as screenTime" uses this very object, and a test can swap a call out after loading.
    __esModule: true,
    SCREEN_TIME_AVAILABLE: true,
    isOn: jest.fn(() => true),
    usedSoFar: jest.fn(() => null),
    health: jest.fn(() => 'fine'),
    applyPlan: jest.fn(async () => true),
    registeredGoal: jest.fn(() => 180),
    registeredRecharge: jest.fn(() => 360),
    askPermission: jest.fn(async () => 'approved'),
    busyRegistering: jest.fn(() => false),
    clearPicks: jest.fn(),
    countAgain: jest.fn(async () => true),
    recountDue: jest.fn(() => true),
    rearmPending: jest.fn(() => false),
    markRecounted: jest.fn(),
    coverAgain: jest.fn(),
    moveToEverything: jest.fn(() => false),
    ladderOutOfDate: jest.fn(() => false),
    essentialsChosen: jest.fn(() => true),
    countSettled: jest.fn(() => true),
    coverEmptyNow: jest.fn(),
    grantExtraTime: jest.fn(async () => {}),
    endExtraTime: jest.fn(),
    holdLocks: jest.fn(),
    locksHeldUntil: jest.fn(() => 0),
    noteHistoryLoss: jest.fn(),
    noteKnown: jest.fn(),
    onCheckpoint: jest.fn(() => () => {}),
    picksAfter: jest.fn(() => false),
    essentialsAfter: jest.fn(() => 0),
    startWaitingPicks: jest.fn(() => false),
    askAfter: jest.fn(() => 3),
    startWaitingAsk: jest.fn(() => false),
    keepAskList: jest.fn(),
    refreshScreens: jest.fn(),
    releaseLocks: jest.fn(),
    reloadWidget: jest.fn(),
    shareWithWidget: jest.fn(),
    rightAgain: jest.fn(),
    turnOff: jest.fn(),
    wrongSince: jest.fn((now: number) => now),
    permission: jest.fn(() => 'approved'),
    holdMorning: jest.fn(),
    applyMorning: jest.fn(async () => {}),
    coverMorningNow: jest.fn(),
  };
}

/** A fake of Ask first's phone side, with every call recorded. */
function fakeAsk(): Fake {
  return {
    __esModule: true,
    allowAskFirst: jest.fn(),
    applyAskFirst: jest.fn(async () => {}),
    openAsk: jest.fn(async () => ({ until: new Date(Date.now() + 10 * 60_000), inUse: false })),
    askClosedAt: jest.fn(() => 0),
    askActive: jest.fn(() => false),
    holdAskScreen: jest.fn(),
    tappedKey: jest.fn(() => 'list'),
  };
}

/** A saved copy that has been through setup, counting, `used` minutes into a 3-hour day. */
function saved(used: number, extra: Record<string, unknown> = {}) {
  const now = new Date();
  const start = new Date(now.getFullYear(), now.getMonth(), now.getDate(), 6, 0);
  if (start > now) start.setDate(start.getDate() - 1);
  return {
    v: 1,
    settings: { goalMinutes: 180, rechargeMinute: 360, countMode: 'custom', emptyLevel: 'work', allowed: [] },
    day: { periodStart: start.toISOString(), usedMinutes: used, topUps: 0, unlockedUntil: null, uncounted: false },
    watching: true,
    setupDone: true,
    history: [],
    ...extra,
  };
}

/** A fresh store module over `phone`, with `raw` as the saved copy. `first` runs before the store is loaded, among the same fresh modules. */
function load(phone: Fake, raw: unknown, ask: Fake = fakeAsk(), first: () => void = () => {}) {
  let mod: typeof import('../store') | undefined;
  let rn: typeof import('react-native') | undefined;
  jest.isolateModules(() => {
    jest.doMock('@/platform/screenTime', () => phone);
    jest.doMock('@/platform/askFirst', () => ask);
    jest.doMock('@/platform/storage', () => ({ readSaved: jest.fn(async () => raw), writeSaved: jest.fn(async () => {}) }));
    first();
    // A fresh copy per test needs require inside isolateModules.
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    mod = require('../store');
    // The copy of React Native the store sees, for a test to stand in for the phone's app state.
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    rn = require('react-native');
  });
  return { ...(mod as typeof import('../store')), rn: rn as typeof import('react-native') };
}

// The store looks again on timers after some changes; fake ones keep a test from leaving them running.
// The clock starts at noon on a day of its own, not at the machine's time: a test that moves on an hour
// or so must not cross the 6 AM recharge by accident. (Run in the 20 minutes before 6 AM, three tests
// that wait for earned time or a pass to end failed, on a day that had rolled over under them.)
// A test about a time of day sets its own with jest.setSystemTime.
beforeEach(() => {
  jest.useFakeTimers({ now: new Date(2026, 10, 25, 12, 0) });
});

afterEach(() => {
  jest.clearAllTimers();
  jest.useRealTimers();
});

describe('starting up', () => {
  it('opens even when the phone throws while loading', async () => {
    const phone = fakePhone();
    let broken = true;
    const fails = (fine: unknown) =>
      jest.fn(() => {
        if (broken) throw new Error('native module gone');
        return fine;
      });
    phone.isOn = fails(true);
    phone.health = fails('fine');
    const { store } = load(phone, saved(40));
    await store.start();
    broken = false;
    expect(store.get().state).toBe('ready');
    expect(store.get().doc.day.usedMinutes).toBe(40);
    expect(phone.noteHistoryLoss).toHaveBeenCalledWith('started without the phone after an error while loading');
  });

  it('opens on a fresh copy when the saved one is junk', async () => {
    const { store } = load(fakePhone(), 'not a doc');
    await store.start();
    expect(store.get().state).toBe('ready');
    expect(store.get().doc.setupDone).toBe(false);
  });
});

describe('marking a day not fully counted', () => {
  it('ignores a single bad reading', async () => {
    const phone = fakePhone();
    const { store } = load(phone, saved(40));
    await store.start();
    phone.health = jest.fn(() => 'notRegistered');
    store.tick(new Date());
    expect(store.get().doc.day.uncounted).toBe(false);
  });

  it('marks it once counting has looked wrong for two minutes', async () => {
    const phone = fakePhone();
    const { store } = load(phone, saved(40));
    await store.start();
    phone.health = jest.fn(() => 'accessOff');
    phone.wrongSince = jest.fn((now: number) => now - 3 * 60 * 1000);
    store.tick(new Date());
    expect(store.get().doc.day.uncounted).toBe(true);
    expect(phone.noteHistoryLoss).toHaveBeenCalledWith(expect.stringContaining('today marked not fully counted (accessOff'));
  });

  it('never marks it during setup', async () => {
    const phone = fakePhone();
    const { store } = load(phone, saved(40, { setupDone: false }));
    await store.start();
    phone.health = jest.fn(() => 'notRegistered');
    phone.wrongSince = jest.fn((now: number) => now - 60 * 60 * 1000);
    store.tick(new Date());
    expect(store.get().doc.day.uncounted).toBe(false);
  });

  it('never marks it while Plainlimit itself is registering', async () => {
    const phone = fakePhone();
    const { store } = load(phone, saved(40));
    await store.start();
    phone.health = jest.fn(() => 'notRegistered');
    phone.busyRegistering = jest.fn(() => true);
    phone.wrongSince = jest.fn((now: number) => now - 60 * 60 * 1000);
    store.tick(new Date());
    expect(store.get().doc.day.uncounted).toBe(false);
  });

  it('counts again by itself, once a battery, after a report that cannot be true', async () => {
    const phone = fakePhone();
    const { store } = load(phone, saved(80));
    await store.start();
    phone.health = jest.fn(() => 'miscounted');
    store.tick(new Date());
    // Lets the recount finish (and its redraw set its timers) while the timers are still fake.
    await Promise.resolve();
    await Promise.resolve();
    expect(phone.countAgain).toHaveBeenCalledTimes(1);
    expect(phone.markRecounted).toHaveBeenCalledTimes(1);
    // Noted first, so the registration that follows is guarded by what is known now.
    expect(phone.noteKnown).toHaveBeenCalledWith(expect.objectContaining({ goalMinutes: 180 }));
    expect(store.get().doc.day.uncounted).toBe(false);
    // Already done for this battery: Today offers Count again instead.
    phone.recountDue = jest.fn(() => false);
    store.tick(new Date());
    expect(phone.countAgain).toHaveBeenCalledTimes(1);
  });

  it('leaves the counting to the phone while it is about to set it up again by itself', async () => {
    const phone = fakePhone();
    const { store } = load(phone, saved(80));
    await store.start();
    phone.health = jest.fn(() => 'miscounted');
    phone.rearmPending = jest.fn(() => true);
    phone.wrongSince = jest.fn((now: number) => now - 60 * 60 * 1000);
    store.tick(new Date());
    await Promise.resolve();
    expect(phone.countAgain).not.toHaveBeenCalled();
    // Nor is the day marked for it: the fault is about to be put right.
    expect(store.get().doc.day.uncounted).toBe(false);
    // The phone's timer never came: the app does it after all.
    phone.rearmPending = jest.fn(() => false);
    phone.wrongSince = jest.fn((now: number) => now);
    store.tick(new Date());
    await Promise.resolve();
    await Promise.resolve();
    expect(phone.countAgain).toHaveBeenCalledTimes(1);
  });

  it('does not count again by itself while the battery is empty: that lock is real', async () => {
    const phone = fakePhone();
    const { store } = load(phone, saved(180));
    await store.start();
    phone.health = jest.fn(() => 'miscounted');
    store.tick(new Date());
    expect(phone.countAgain).not.toHaveBeenCalled();
  });

  it('clears the run of bad readings when counting looks fine again', async () => {
    const phone = fakePhone();
    const { store } = load(phone, saved(40));
    await store.start();
    store.tick(new Date());
    expect(phone.rightAgain).toHaveBeenCalled();
  });

  it('marks it straight away when counting is turned off', async () => {
    const phone = fakePhone();
    const { store } = load(phone, saved(40));
    await store.start();
    store.turnOffScreenTime();
    expect(store.get().doc.day.uncounted).toBe(true);
    expect(store.get().doc.watching).toBe(false);
  });
});

describe('locked settings', () => {
  it('locks the settings while the battery is empty', async () => {
    const phone = fakePhone();
    const { store, settingsLocked } = load(phone, saved(180));
    await store.start();
    expect(settingsLocked()).toBe(true);
    store.stepGoal(1);
    expect(store.get().doc.settings.goalMinutes).toBe(180);
  });

  it('leaves them open while setup holds the locks', async () => {
    const phone = fakePhone();
    phone.locksHeldUntil = jest.fn(() => Date.now() + 3600 * 1000);
    const { store, settingsLocked } = load(phone, saved(240));
    await store.start();
    expect(settingsLocked()).toBe(false);
    // Open, but a higher goal still waits for the recharge (goal.ts).
    store.stepGoal(1);
    expect(store.get().doc.settings).toMatchObject({ goalMinutes: 180, nextGoalMinutes: 195 });
  });

  it('lets the day setup finished in change the goal at once, "start tomorrow" too', async () => {
    const phone = fakePhone();
    phone.locksHeldUntil = jest.fn(() => Date.now() + 3600 * 1000);
    const raw = saved(240);
    const { store } = load(phone, { ...raw, day: { ...raw.day, firstDay: true } });
    await store.start();
    store.stepGoal(1);
    expect(store.get().doc.settings.goalMinutes).toBe(195);
    expect(store.get().doc.settings.nextGoalMinutes).toBeUndefined();
  });

  it('leaves them open with cells left', async () => {
    const { store, settingsLocked } = load(fakePhone(), saved(60));
    await store.start();
    expect(settingsLocked()).toBe(false);
  });
});

describe('the daily goal', () => {
  /** A saved copy from the battery before this morning's recharge, with a 4-hour goal waiting for it. */
  function waitingSinceYesterday(used: number) {
    const raw = saved(used);
    const start = new Date(raw.day.periodStart);
    start.setDate(start.getDate() - 1);
    return { ...raw, settings: { ...raw.settings, nextGoalMinutes: 240 }, day: { ...raw.day, periodStart: start.toISOString(), startGoalMinutes: 180 } };
  }
  const plans = (phone: Fake) => (phone.applyPlan as jest.Mock).mock.calls.map((call) => (call[0] as { goalMinutes: number }).goalMinutes);

  it('waits for the recharge to raise it, and tells the phone only when today\'s goal changes', async () => {
    const phone = fakePhone();
    const { store, STEP_SETTLE_MS } = load(phone, saved(60));
    await store.start();
    jest.advanceTimersByTime(1000);
    const before = plans(phone).length;
    store.stepGoal(1);
    store.stepGoal(1);
    jest.advanceTimersByTime(1000);
    expect(store.get().doc.settings).toMatchObject({ goalMinutes: 180, nextGoalMinutes: 210 });
    expect(plans(phone).length).toBe(before);
    for (let i = 0; i < 3; i++) store.stepGoal(-1);
    jest.advanceTimersByTime(STEP_SETTLE_MS + 100);
    expect(store.get().doc.settings.goalMinutes).toBe(165);
    expect(store.get().doc.settings.nextGoalMinutes).toBeUndefined();
    expect(plans(phone).slice(before)).toEqual([165]);
  });

  it('tells the phone once the taps have stopped, not on each one', async () => {
    const phone = fakePhone();
    const { store, STEP_SETTLE_MS } = load(phone, saved(60));
    await store.start();
    jest.advanceTimersByTime(1000);
    const before = plans(phone).length;
    for (let i = 0; i < 3; i++) {
      store.stepGoal(-1);
      jest.advanceTimersByTime(1000);
    }
    // A second between taps is still one run of taps.
    expect(plans(phone).length).toBe(before);
    jest.advanceTimersByTime(STEP_SETTLE_MS);
    expect(plans(phone).slice(before)).toEqual([135]);
  });

  it('a change still waiting goes to the phone as soon as the app is left', async () => {
    const phone = fakePhone();
    const { store, STEP_SETTLE_MS, rn } = load(phone, saved(60));
    let changed: ((state: string) => void) | undefined;
    jest.spyOn(rn.AppState, 'addEventListener').mockImplementation((_type, listener) => {
      changed = listener as (state: string) => void;
      return { remove: () => {} } as ReturnType<typeof rn.AppState.addEventListener>;
    });
    await store.start();
    jest.advanceTimersByTime(1000);
    const before = plans(phone).length;
    store.stepGoal(-1);
    changed?.('inactive');
    expect(plans(phone).slice(before)).toEqual([165]);
    jest.advanceTimersByTime(STEP_SETTLE_MS + 100);
    expect(plans(phone).slice(before)).toEqual([165]);
  });

  it('going back up after a lowering takes off the lower goal\'s screens, and never lowers past what is used', async () => {
    const phone = fakePhone();
    // The phone holds whatever goal it was last given.
    let registered = 180;
    phone.applyPlan = jest.fn(async (s: { goalMinutes: number }) => {
      registered = s.goalMinutes;
      return true;
    });
    phone.registeredGoal = jest.fn(() => registered);
    const { store, STEP_SETTLE_MS } = load(phone, saved(140));
    await store.start();
    expect(store.canStepGoal(-1)).toBe(true);
    for (let i = 0; i < 5; i++) store.stepGoal(-1);
    // 2:30 would leave nothing of the battery at 2:20 used.
    expect(store.get().doc.settings.goalMinutes).toBe(150);
    expect(store.canStepGoal(-1)).toBe(false);
    // Back up before the phone was told: it never had the lower goal, so nothing to take off.
    store.stepGoal(1);
    jest.advanceTimersByTime(STEP_SETTLE_MS + 100);
    expect(registered).toBe(165);
    expect(phone.coverAgain).not.toHaveBeenCalled();
    store.stepGoal(-1);
    jest.advanceTimersByTime(STEP_SETTLE_MS + 100);
    expect(registered).toBe(150);
    store.stepGoal(1);
    expect(phone.coverAgain).not.toHaveBeenCalled();
    jest.advanceTimersByTime(STEP_SETTLE_MS + 100);
    expect(phone.coverAgain).toHaveBeenCalledTimes(1);
    expect(phone.coverAgain).toHaveBeenCalledWith(false, expect.objectContaining({ goalMinutes: 165 }), 0);
    expect(registered).toBe(165);
  });

  it('starts a waiting goal at the recharge, registers the day with it, and takes off what the old goal covered', async () => {
    const phone = fakePhone();
    const { store } = load(phone, waitingSinceYesterday(170));
    await store.start();
    expect(store.get().doc.settings.goalMinutes).toBe(240);
    expect(store.get().doc.settings.nextGoalMinutes).toBeUndefined();
    expect(store.get().doc.history[store.get().doc.history.length - 1]).toMatchObject({ goalMinutes: 180, usedMinutes: 170 });
    expect(phone.coverAgain).toHaveBeenCalledWith(false, expect.objectContaining({ goalMinutes: 240 }), 0);
    jest.advanceTimersByTime(1000);
    expect(plans(phone)).toContain(240);
  });

  it('puts the covers straight back when the battery is empty under the new goal too', async () => {
    const phone = fakePhone();
    phone.usedSoFar = jest.fn(() => 250);
    const { store } = load(phone, waitingSinceYesterday(170));
    await store.start();
    expect(phone.coverAgain).toHaveBeenCalledWith(true, expect.objectContaining({ goalMinutes: 240 }), 0);
  });

  it('leaves the phone alone when it already has the goal', async () => {
    const phone = fakePhone();
    phone.registeredGoal = jest.fn(() => 240);
    const { store } = load(phone, waitingSinceYesterday(170));
    await store.start();
    jest.advanceTimersByTime(1000);
    expect(phone.coverAgain).not.toHaveBeenCalled();
    expect(plans(phone)).not.toContain(240);
  });

  it('starts it at the recharge while the app is open', async () => {
    jest.setSystemTime(new Date(2026, 10, 20, 22, 0));
    const phone = fakePhone();
    const { store } = load(phone, saved(170));
    await store.start();
    for (let i = 0; i < 4; i++) store.stepGoal(1);
    expect(store.get().doc.settings).toMatchObject({ goalMinutes: 180, nextGoalMinutes: 240 });
    jest.setSystemTime(new Date(2026, 10, 21, 6, 1));
    store.tick(new Date());
    expect(store.get().doc.settings.goalMinutes).toBe(240);
    expect(store.get().doc.day.startGoalMinutes).toBe(240);
    expect(phone.coverAgain).toHaveBeenCalledWith(false, expect.objectContaining({ goalMinutes: 240 }), 0);
    jest.advanceTimersByTime(1000);
    expect(plans(phone)).toContain(240);
  });

  it('changes freely on the day setup finished in', async () => {
    const phone = fakePhone();
    const { store } = load(phone, saved(170, { setupDone: false }));
    await store.start();
    store.startCounting();
    expect(store.get().doc.day.firstDay).toBe(true);
    for (let i = 0; i < 4; i++) store.stepGoal(1);
    expect(store.get().doc.settings.goalMinutes).toBe(240);
    expect(store.get().doc.settings.nextGoalMinutes).toBeUndefined();
  });

  it('gives no free day to a phone that was already through setup', async () => {
    const { store } = load(fakePhone(), saved(30));
    await store.start();
    store.finishSetup();
    expect(store.get().doc.day.firstDay).toBeUndefined();
  });
});

describe('a change of what counts', () => {
  it('a day registered by a version that counted a list of apps is registered again, counting everything', async () => {
    const phone = fakePhone();
    phone.moveToEverything = jest.fn(() => true);
    const { store } = load(phone, saved(60));
    await store.start();
    expect(phone.moveToEverything).toHaveBeenCalledWith(180);
    expect(phone.applyPlan).not.toHaveBeenCalled();
    jest.advanceTimersByTime(10);
    expect(phone.applyPlan).toHaveBeenCalledTimes(1);
  });

  it('a day registered with the essentials\' old, wider rungs is registered again with the new ones (tally.ts, LADDER)', async () => {
    const phone = fakePhone();
    phone.ladderOutOfDate = jest.fn(() => true);
    const { store } = load(phone, saved(60));
    await store.start();
    expect(phone.ladderOutOfDate).toHaveBeenCalled();
    jest.advanceTimersByTime(10);
    expect(phone.applyPlan).toHaveBeenCalledTimes(1);
  });

  it('a day already counting everything is left as it is', async () => {
    const phone = fakePhone();
    const { store } = load(phone, saved(60));
    await store.start();
    jest.advanceTimersByTime(5000);
    expect(phone.applyPlan).not.toHaveBeenCalled();
  });

  it('puts the covers up again from the new picks while the battery is empty', async () => {
    const phone = fakePhone();
    phone.picksAfter = jest.fn(() => true);
    const { store } = load(phone, saved(180));
    await store.start();
    store.picksChanged();
    expect(phone.coverAgain).toHaveBeenCalledWith(true, expect.objectContaining({ goalMinutes: 180 }), 0);
  });

  it('leaves them off while earned time runs', async () => {
    const phone = fakePhone();
    phone.picksAfter = jest.fn(() => true);
    const { store } = load(phone, saved(180));
    await store.start();
    // Earned time, as the puzzle grants it.
    store.earnTopUp();
    expect(store.get().doc.day.unlockedUntil).not.toBeNull();
    store.picksChanged();
    expect(phone.coverAgain).toHaveBeenLastCalledWith(false, expect.anything(), expect.any(Number));
  });

  it('when new picks leave charge in the battery, the covers come off once the earned time has run out', async () => {
    const phone = fakePhone();
    phone.picksAfter = jest.fn(() => true);
    const { store } = load(phone, saved(180));
    await store.start();
    store.earnTopUp();
    store.picksChanged();
    // The phone re-reports the day for the new picks: what the new essentials used today no longer counts.
    phone.usedSoFar = jest.fn(() => 150);
    jest.advanceTimersByTime(20 * 60_000);
    (phone.coverAgain as jest.Mock).mockClear();
    store.tick(new Date());
    expect(store.get().doc.day.usedMinutes).toBe(150);
    expect(phone.coverAgain).toHaveBeenCalledWith(false, expect.anything(), expect.any(Number));
  });

  it('the first choice of essentials on an empty battery takes the covers off once the day is counted without them', async () => {
    const phone = fakePhone();
    phone.essentialsChosen = jest.fn(() => false);
    phone.picksAfter = jest.fn(() => true);
    phone.usedSoFar = jest.fn(() => 180);
    const { store } = load(phone, saved(180));
    await store.start();
    // Apple's list closes on the first choice: from here the essentials are chosen.
    phone.essentialsAfter = jest.fn(() => {
      phone.essentialsChosen = jest.fn(() => true);
      return 0;
    });
    expect(store.essentialsClosed()).toBe(0);
    // Still empty as the list closes: the covers go back up from the new list.
    expect(phone.coverAgain).toHaveBeenLastCalledWith(true, expect.anything(), 0);
    // The phone re-reports the day: what the essentials used no longer counts.
    phone.usedSoFar = jest.fn(() => 95);
    jest.advanceTimersByTime(7000);
    expect(store.get().doc.day.usedMinutes).toBe(95);
    expect(phone.coverAgain).toHaveBeenLastCalledWith(false, expect.anything(), 0);
    // Once is enough: the later looks leave the phone alone.
    const calls = (phone.coverAgain as jest.Mock).mock.calls.length;
    jest.advanceTimersByTime(90_000);
    expect((phone.coverAgain as jest.Mock).mock.calls.length).toBe(calls);
  });

  it('the covers stay up after a first choice that leaves the battery empty, and after any later change', async () => {
    const phone = fakePhone();
    phone.essentialsChosen = jest.fn(() => false);
    phone.picksAfter = jest.fn(() => true);
    phone.usedSoFar = jest.fn(() => 180);
    const { store } = load(phone, saved(180));
    await store.start();
    phone.essentialsAfter = jest.fn(() => {
      phone.essentialsChosen = jest.fn(() => true);
      return 0;
    });
    store.essentialsClosed();
    jest.advanceTimersByTime(90_000);
    expect(phone.coverAgain).toHaveBeenLastCalledWith(true, expect.anything(), 0);
    // A later change on an empty battery waits for the recharge (essentials.ts): nothing comes off for it.
    phone.usedSoFar = jest.fn(() => 95);
    (phone.coverAgain as jest.Mock).mockClear();
    store.essentialsClosed();
    phone.usedSoFar = jest.fn(() => 180);
    jest.advanceTimersByTime(90_000);
    expect(phone.coverAgain).not.toHaveBeenCalledWith(false, expect.anything(), expect.any(Number));
  });
});

describe('turning counting on', () => {
  it('says "denied" when access is refused, and leaves counting off', async () => {
    const phone = fakePhone();
    phone.isOn = jest.fn(() => false);
    phone.askPermission = jest.fn(async () => 'denied');
    const { store } = load(phone, saved(0, { watching: false }));
    await store.start();
    expect(await store.turnOnScreenTime()).toBe('denied');
    expect(store.get().doc.watching).toBe(false);
    expect(phone.applyPlan).not.toHaveBeenCalled();
  });

  it('starts counting with the essentials never chosen: everything counts', async () => {
    // App Review, 1.1.0 on an iPad: setup's essentials skipped, then "Turn on Screen Time" did nothing, as nothing could be counted.
    const phone = fakePhone();
    phone.isOn = jest.fn(() => false);
    phone.essentialsChosen = jest.fn(() => false);
    const { store } = load(phone, saved(0, { watching: false }));
    await store.start();
    expect(await store.turnOnScreenTime()).toBe('on');
    expect(store.get().doc.watching).toBe(true);
    expect(phone.applyPlan).toHaveBeenCalledTimes(1);
  });

  it('says "failed" when the phone will not register the day', async () => {
    const phone = fakePhone();
    phone.isOn = jest.fn(() => false);
    phone.applyPlan = jest.fn(async () => false);
    const { store } = load(phone, saved(0, { watching: false }));
    await store.start();
    expect(await store.turnOnScreenTime()).toBe('failed');
    expect(store.get().doc.watching).toBe(false);
  });
});

describe('Ask first', () => {
  it('is put on the phone at start and when its settings change, and kept with the settings', async () => {
    const phone = fakePhone();
    const ask = fakeAsk();
    const { store } = load(phone, saved(30), ask);
    await store.start();
    expect(ask.applyAskFirst).toHaveBeenCalledTimes(1);
    store.setPro(true, true);
    store.setAskFirst({ on: true, openMinutes: 15, whileInUse: false });
    expect(store.get().doc.settings.askFirst).toEqual({ on: true, openMinutes: 15, whileInUse: false });
    expect(ask.applyAskFirst).toHaveBeenLastCalledWith({ on: true, openMinutes: 15, whileInUse: false }, { empty: false, recharge: expect.any(String) });
  });

  it('starts on "Until I leave it" for someone who has never chosen an open time', async () => {
    const phone = fakePhone();
    const ask = fakeAsk();
    const { store } = load(phone, saved(30), ask);
    await store.start();
    store.askPicksClosed();
    expect(store.get().doc.settings.askFirst).toEqual({ on: true, openMinutes: 10, whileInUse: true });
    expect(ask.applyAskFirst).toHaveBeenLastCalledWith({ on: true, openMinutes: 10, whileInUse: true }, { empty: false, recharge: expect.any(String) });
  });

  it('turns on when apps are picked in Apple\'s list, keeps the open time, and turns off when the list is emptied (at the recharge)', async () => {
    const phone = fakePhone();
    const ask = fakeAsk();
    const { store } = load(phone, saved(30), ask);
    await store.start();
    store.setAskFirst({ openMinutes: 15, whileInUse: false });
    store.askPicksClosed();
    expect(phone.askAfter).toHaveBeenLastCalledWith(false);
    expect(store.get().doc.settings.askFirst).toEqual({ on: true, openMinutes: 15, whileInUse: false });
    expect(ask.applyAskFirst).toHaveBeenLastCalledWith({ on: true, openMinutes: 15, whileInUse: false }, { empty: false, recharge: expect.any(String) });
    store.setAskFirst({ on: false });
    expect(store.get().doc.settings.askFirst).toEqual({ on: false, openMinutes: 15, whileInUse: false });
    phone.askAfter = jest.fn(() => 0);
    store.askPicksClosed();
    expect(store.get().doc.settings.askFirst).toEqual({ on: false, openMinutes: 15, whileInUse: false });
    phone.askAfter = jest.fn(() => 2);
    store.askPicksClosed();
    expect(store.get().doc.settings.askFirst?.on).toBe(true);
    // Emptied while on: a loosening, so it stays on until the recharge (changes.ts).
    phone.askAfter = jest.fn(() => 0);
    store.askPicksClosed();
    expect(store.get().doc.settings.askFirst).toEqual({ on: true, offAtRecharge: true, openMinutes: 15, whileInUse: false });
  });

  it('"Until I leave it" is one of the open choices: kept, sent to the phone, and a number chosen later takes its place', async () => {
    const phone = fakePhone();
    const ask = fakeAsk();
    const { store } = load(phone, saved(30), ask);
    await store.start();
    store.setAskFirst({ on: true, openMinutes: 15 });
    store.setAskFirst({ whileInUse: true });
    expect(store.get().doc.settings.askFirst).toEqual({ on: true, openMinutes: 15, whileInUse: true });
    expect(ask.applyAskFirst).toHaveBeenLastCalledWith({ on: true, openMinutes: 15, whileInUse: true }, { empty: false, recharge: expect.any(String) });
    await store.openAskFirst();
    expect(ask.openAsk).toHaveBeenLastCalledWith({ on: true, openMinutes: 15, whileInUse: true }, expect.any(Number), expect.any(Date));
    store.setAskFirst({ openMinutes: 5, whileInUse: false });
    expect(store.get().doc.settings.askFirst).toEqual({ on: true, openMinutes: 5, whileInUse: false });
  });

  it('is left alone while counting is off', async () => {
    const phone = fakePhone();
    const ask = fakeAsk();
    const { store } = load(phone, saved(30, { watching: false }), ask);
    phone.isOn = jest.fn(() => false);
    await store.start();
    store.setAskFirst({ on: true });
    expect(ask.applyAskFirst).not.toHaveBeenCalled();
  });

  it('opening it while the battery is empty puts the battery\'s covers back, so counted apps stay locked', async () => {
    const phone = fakePhone();
    const ask = fakeAsk();
    const { store } = load(phone, saved(180, { settings: { goalMinutes: 180, rechargeMinute: 360, countMode: 'custom', emptyLevel: 'work', allowed: [], askFirst: { on: true, openMinutes: 10 } } }), ask);
    await store.start();
    (phone.coverEmptyNow as jest.Mock).mockClear();
    expect(await store.openAskFirst()).not.toBeNull();
    expect(ask.openAsk).toHaveBeenCalledWith({ on: true, openMinutes: 10 }, expect.any(Number), expect.any(Date));
    expect(phone.coverEmptyNow).toHaveBeenCalledTimes(1);
  });

  it('opening it with charge left touches nothing of the battery\'s', async () => {
    const phone = fakePhone();
    const ask = fakeAsk();
    const { store } = load(phone, saved(40), ask);
    await store.start();
    (phone.coverEmptyNow as jest.Mock).mockClear();
    await store.openAskFirst();
    expect(phone.coverEmptyNow).not.toHaveBeenCalled();
  });

  it('never stops the app from starting, even if the phone throws', async () => {
    const phone = fakePhone();
    const ask = fakeAsk();
    phone.permission = jest.fn(() => {
      throw new Error('no');
    });
    const { store } = load(phone, saved(30), ask);
    await store.start();
    expect(store.get().state).toBe('ready');
  });
});

describe('emergency passes', () => {
  it('a new record starts with one pass; using it opens the settings and everything for 15 minutes, once a day', async () => {
    const phone = fakePhone();
    const { store, settingsLocked } = load(phone, saved(180));
    await store.start();
    expect(store.get().doc.record?.passes).toBe(1);
    expect(settingsLocked()).toBe(true);
    expect(store.passCheck()).toBe('ok');
    expect(store.usePass()).toBe(true);
    const doc = store.get().doc;
    expect(doc.record?.passes).toBe(0);
    expect(doc.day.unlockedUntil).toBe(doc.record?.passUntil);
    expect(phone.grantExtraTime).toHaveBeenCalledTimes(1);
    expect(settingsLocked()).toBe(false);
    // Not twice in a battery's day, whatever is in the bank.
    expect(store.usePass()).toBe(false);
    expect(store.passCheck()).toBe('running');
  });

  it('a pass opens the Second thought apps for its 15 minutes, whatever their own open choice', async () => {
    const phone = fakePhone();
    const ask = fakeAsk();
    const { store } = load(phone, saved(180, { settings: { goalMinutes: 180, rechargeMinute: 360, countMode: 'custom', emptyLevel: 'work', allowed: [], askFirst: { on: true, openMinutes: 5, whileInUse: true } } }), ask);
    await store.start();
    expect(store.usePass()).toBe(true);
    // The whole list, whatever was tapped.
    expect(ask.openAsk).toHaveBeenLastCalledWith({ on: true, openMinutes: 15, whileInUse: false }, expect.any(Number), expect.any(Date), true);
  });

  /** A phone that holds whatever goal it was last given, and the store on an empty battery (3:20 used of 3:00) with the pass just used. */
  async function passUsed() {
    const phone = fakePhone();
    let registered = 180;
    phone.applyPlan = jest.fn(async (s: { goalMinutes: number }) => {
      registered = s.goalMinutes;
      return true;
    });
    phone.registeredGoal = jest.fn(() => registered);
    const loaded = load(phone, saved(200));
    await loaded.store.start();
    jest.advanceTimersByTime(1000);
    expect(loaded.store.usePass()).toBe(true);
    // Start-up covered the empty battery; only what comes after the pass matters here.
    (phone.coverEmptyNow as jest.Mock).mockClear();
    return { phone, ...loaded, registered: () => registered };
  }

  it('while it runs, more time starts today; a battery that outlasts the pass takes over from it, covering nothing', async () => {
    const { phone, store, settingsLocked, STEP_SETTLE_MS, registered } = await passUsed();
    expect(settingsLocked()).toBe(false);
    expect(store.canStepGoal(1)).toBe(true);
    for (let i = 0; i < 4; i++) store.stepGoal(1);
    expect(store.get().doc.settings.goalMinutes).toBe(240);
    expect(store.get().doc.settings.nextGoalMinutes).toBeUndefined();
    expect(phone.endExtraTime).not.toHaveBeenCalled();
    jest.advanceTimersByTime(STEP_SETTLE_MS + 100);
    // 40 minutes of battery outlast the pass's 15: the pass's timer stops without covering, and the battery goes on.
    expect(registered()).toBe(240);
    expect(phone.endExtraTime).toHaveBeenCalledTimes(1);
    expect(store.get().doc.day.unlockedUntil).toBeNull();
    expect(phone.coverAgain).toHaveBeenLastCalledWith(false, expect.objectContaining({ goalMinutes: 240 }), 0);
    // The settings stay open for the rest of the pass, and after it too while the battery has charge.
    expect(store.passCheck()).toBe('running');
    jest.advanceTimersByTime(16 * 60_000);
    store.tick(new Date());
    expect(settingsLocked()).toBe(false);
    expect(phone.coverEmptyNow).not.toHaveBeenCalled();
  });

  it('a raise that gives less than the pass has left lets the pass run; with charge left at its end, the covers come off once', async () => {
    const { phone, store, STEP_SETTLE_MS, registered } = await passUsed();
    store.stepGoal(1);
    store.stepGoal(1);
    jest.advanceTimersByTime(STEP_SETTLE_MS + 100);
    expect(registered()).toBe(210);
    expect(phone.endExtraTime).not.toHaveBeenCalled();
    expect(store.get().doc.day.unlockedUntil).not.toBeNull();
    // The phone covers the apps by the clock as the pass ends; the app finds 10 minutes left in the battery.
    jest.advanceTimersByTime(16 * 60_000);
    (phone.coverAgain as jest.Mock).mockClear();
    store.tick(new Date());
    store.tick(new Date());
    expect(phone.coverAgain).toHaveBeenCalledTimes(1);
    expect(phone.coverAgain).toHaveBeenCalledWith(false, expect.objectContaining({ goalMinutes: 210 }), 0);
    expect(phone.coverEmptyNow).not.toHaveBeenCalled();
  });

  it('ending on a battery still empty, the covers stay up', async () => {
    const { phone, store } = await passUsed();
    jest.advanceTimersByTime(16 * 60_000);
    (phone.coverAgain as jest.Mock).mockClear();
    store.tick(new Date());
    expect(phone.coverEmptyNow).toHaveBeenCalledTimes(1);
    expect(phone.coverAgain).not.toHaveBeenCalled();
  });

  it('without a pass, more time still waits for the recharge', async () => {
    const phone = fakePhone();
    const { store } = load(phone, saved(100));
    await store.start();
    store.stepGoal(1);
    expect(store.get().doc.settings).toMatchObject({ goalMinutes: 180, nextGoalMinutes: 195 });
  });

  it('with none in the bank, nothing opens', async () => {
    const phone = fakePhone();
    const now = new Date();
    const record = { passes: 0, lastAdded: '2099-01-05', since: now.toISOString(), uses: [], passUntil: null };
    const { store } = load(phone, saved(180, { record }));
    await store.start();
    expect(store.passCheck()).toBe('none');
    expect(store.usePass()).toBe(false);
    expect(phone.grantExtraTime).not.toHaveBeenCalled();
  });
});

describe('Pro', () => {
  const withAsk = (on: boolean) => saved(30, { settings: { goalMinutes: 180, rechargeMinute: 360, countMode: 'custom', emptyLevel: 'work', allowed: [], askFirst: { on, openMinutes: 10 } } });

  it('without it, the recharge time stays, sums stay normal and Second thought can\'t be switched on; the ready-made lock messages are free, own words are not', async () => {
    const phone = fakePhone();
    const { store } = load(phone, saved(30));
    await store.start();
    store.setPro(false, true);
    store.stepRecharge(1);
    store.setSumLevel('hard');
    expect(store.get().doc.settings.rechargeMinute).toBe(360);
    expect(store.get().doc.settings.sumLevel).toBe('normal');
    const before = store.get().doc.settings.askFirst;
    store.setAskFirst({ on: true, openMinutes: 15, whileInUse: false });
    store.askPicksClosed();
    expect(phone.askAfter).not.toHaveBeenCalled();
    expect(store.get().doc.settings.askFirst).toEqual(before);
    expect(await store.openAskFirst()).toBeNull();
    store.setLockMessage('  Go   outside. ');
    expect(store.get().doc.settings.lockMessage).toBeUndefined();
    store.setLockMessage('  Text someone   you miss. ');
    expect(store.get().doc.settings.lockMessage).toBe('Text someone you miss.');
    expect(phone.refreshScreens).toHaveBeenCalledWith(expect.objectContaining({ lockMessage: 'Text someone you miss.' }), 0);
    store.setLockMessage('');
    expect(store.get().doc.settings.lockMessage).toBeUndefined();
  });

  it('what an empty battery does changes the screens without registering the day again', async () => {
    const phone = fakePhone();
    const { store } = load(phone, saved(30));
    await store.start();
    jest.advanceTimersByTime(60_000);
    const registered = (phone.applyPlan as jest.Mock).mock.calls.length;
    (phone.refreshScreens as jest.Mock).mockClear();
    // Build 167: each of these registered the day, and the phone's re-report of it was taken for a wrong reading.
    for (const level of ['warn', 'locked', 'work', 'warn'] as const) {
      store.setEmptyLevel(level);
      jest.advanceTimersByTime(5000);
      expect(store.get().doc.settings.emptyLevel).toBe(level);
      expect(phone.refreshScreens).toHaveBeenLastCalledWith(expect.objectContaining({ emptyLevel: level }), 0);
    }
    expect(phone.refreshScreens).toHaveBeenCalledTimes(4);
    expect((phone.applyPlan as jest.Mock).mock.calls.length).toBe(registered);
  });

  it('with it, the lock message can be words of one\'s own', async () => {
    const { store } = load(fakePhone(), saved(30));
    await store.start();
    store.setPro(true, true);
    store.setLockMessage('  Go   outside. ');
    expect(store.get().doc.settings.lockMessage).toBe('Go outside.');
  });

  it('with it, the recharge time and the sums change', async () => {
    const { store } = load(fakePhone(), saved(30));
    await store.start();
    store.setPro(true, true);
    store.stepRecharge(1);
    store.setSumLevel('hard');
    // The new time waits for this battery to end (recharge.ts).
    expect(store.get().doc.settings).toMatchObject({ rechargeMinute: 360, nextRechargeMinute: 390, sumLevel: 'hard' });
  });

  it('a new recharge time waits for this battery to end, without telling the phone, and starts after it', async () => {
    jest.setSystemTime(new Date(2026, 10, 20, 15, 0));
    const phone = fakePhone();
    const { store } = load(phone, saved(30));
    await store.start();
    store.setPro(true, true);
    jest.advanceTimersByTime(1000);
    const before = (phone.applyPlan as jest.Mock).mock.calls.length;
    const start = store.get().doc.day.periodStart;
    // 6:00 to 4:00 AM: the next battery starts at 6:00 as planned, counted from 4:00.
    for (let i = 0; i < 4; i++) store.stepRecharge(-1);
    jest.advanceTimersByTime(1000);
    expect(store.get().doc.settings).toMatchObject({ rechargeMinute: 360, nextRechargeMinute: 240 });
    expect(store.get().doc.day.periodStart).toBe(start);
    expect((phone.applyPlan as jest.Mock).mock.calls.length).toBe(before);
    jest.setSystemTime(new Date(2026, 10, 21, 6, 5));
    store.tick(new Date());
    expect(store.get().doc.settings.rechargeMinute).toBe(240);
    expect(store.get().doc.settings.nextRechargeMinute).toBeUndefined();
    expect(store.get().doc.day.periodStart).toBe(new Date(2026, 10, 21, 4, 0).toISOString());
    expect(store.get().doc.history[store.get().doc.history.length - 1].start).toBe(start);
    expect(phone.coverAgain).toHaveBeenCalledWith(false, expect.objectContaining({ rechargeMinute: 240 }), 0);
    jest.advanceTimersByTime(1000);
    expect((phone.applyPlan as jest.Mock).mock.calls.slice(before).map((c) => (c[0] as { rechargeMinute: number }).rechargeMinute)).toContain(240);
  });

  it('a later recharge time lets this battery run on to it', async () => {
    jest.setSystemTime(new Date(2026, 10, 20, 15, 0));
    const phone = fakePhone();
    const { store } = load(phone, saved(30));
    await store.start();
    store.setPro(true, true);
    for (let i = 0; i < 4; i++) store.stepRecharge(1);
    expect(store.get().doc.settings.nextRechargeMinute).toBe(480);
    jest.setSystemTime(new Date(2026, 10, 21, 6, 5));
    store.tick(new Date());
    // Still the same battery, now counted from 8:00 the day before, until 8:00.
    expect(store.get().doc.settings.rechargeMinute).toBe(480);
    expect(store.get().doc.day.periodStart).toBe(new Date(2026, 10, 20, 8, 0).toISOString());
    expect(store.get().doc.history).toEqual([]);
    jest.setSystemTime(new Date(2026, 10, 21, 8, 1));
    store.tick(new Date());
    expect(store.get().doc.day.periodStart).toBe(new Date(2026, 10, 21, 8, 0).toISOString());
    expect(store.get().doc.history).toHaveLength(1);
  });

  it('on setup\'s own day, a new recharge time is at once', async () => {
    const phone = fakePhone();
    const raw = saved(30);
    const { store } = load(phone, { ...raw, day: { ...raw.day, firstDay: true } });
    await store.start();
    store.setPro(true, true);
    store.stepRecharge(1);
    expect(store.get().doc.settings.rechargeMinute).toBe(390);
    expect(store.get().doc.settings.nextRechargeMinute).toBeUndefined();
  });

  it('keeps a recharge time chosen before Pro existed', async () => {
    const { store } = load(fakePhone(), saved(30, { settings: { goalMinutes: 180, rechargeMinute: 420, countMode: 'custom', emptyLevel: 'work', allowed: [] } }));
    await store.start();
    store.setPro(false, true);
    expect(store.get().doc.settings.rechargeMinute).toBe(420);
  });

  it('when the phone is known not to have Pro, Second thought stops running with its choices kept, and runs again once Pro is back; the lock message stays', async () => {
    const ask = fakeAsk();
    const { store } = load(fakePhone(), withAsk(true), ask);
    await store.start();
    store.setPro(true, true);
    store.setLockMessage('Go outside.');
    const applied = (ask.applyAskFirst as jest.Mock).mock.calls.length;
    // A refund, or "Act as the free version".
    store.setPro(false, true);
    expect(ask.allowAskFirst).toHaveBeenLastCalledWith(false);
    expect((ask.applyAskFirst as jest.Mock).mock.calls.length).toBe(applied + 1);
    expect(store.get().doc.settings.askFirst).toEqual({ on: true, openMinutes: 10 });
    expect(store.get().doc.settings.lockMessage).toBe('Go outside.');
    // A pass no longer opens a list that isn't running.
    (ask.openAsk as jest.Mock).mockClear();
    store.usePass();
    expect(ask.openAsk).not.toHaveBeenCalled();
    store.setPro(true, true);
    expect(ask.allowAskFirst).toHaveBeenLastCalledWith(true);
    expect((ask.applyAskFirst as jest.Mock).mock.calls.length).toBe(applied + 2);
  });

  it('takes nothing of Second thought away before Pro\'s answer has been read', async () => {
    const ask = fakeAsk();
    const { store } = load(fakePhone(), withAsk(true), ask);
    await store.start();
    const applied = (ask.applyAskFirst as jest.Mock).mock.calls.length;
    // The app has started and the saved answer is not in yet.
    store.setPro(false, false);
    expect(ask.allowAskFirst).not.toHaveBeenCalledWith(false);
    expect((ask.applyAskFirst as jest.Mock).mock.calls.length).toBe(applied);
    expect(await store.openAskFirst()).not.toBeNull();
  });
});

describe('ways to unlock', () => {
  // A made-up way that needs Pro stands in for the next real one (see ways.test.ts).
  const laps = 'laps' as import('@/domain/ways').WayId;
  const plugIn = () => {
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    const ways = require('@/domain/ways') as typeof import('@/domain/ways');
    (ways.WAYS as Record<string, import('@/domain/ways').Way>).laps = { ...ways.WAYS.sums, id: laps, name: 'Laps', pro: true, work: (n) => 2 + n };
  };
  const withChoice = (used: number, choice: Record<string, unknown>) => saved(used, { settings: { goalMinutes: 180, rechargeMinute: 360, countMode: 'custom', emptyLevel: 'work', allowed: [], ...choice } });

  it('earned time lasts as long as the chosen unlock lengths give', async () => {
    const phone = fakePhone();
    const { store } = load(phone, withChoice(180, { unlockLengths: 'five' }));
    await store.start();
    store.setPro(true, true);
    const now = Date.now();
    store.earnTopUp();
    expect(new Date(store.get().doc.day.unlockedUntil as string).getTime()).toBe(now + 5 * 60_000);
    store.earnTopUp();
    // The second adds to the end of the first, and is no shorter or longer.
    expect(new Date(store.get().doc.day.unlockedUntil as string).getTime()).toBe(now + 10 * 60_000);
    expect(store.get().doc.day.topUps).toBe(2);
  });

  it('without Pro only the app\'s own lengths and a free way can be chosen', async () => {
    const phone = fakePhone();
    const { store } = load(phone, saved(30), fakeAsk(), plugIn);
    await store.start();
    store.setPro(false, true);
    (phone.refreshScreens as jest.Mock).mockClear();
    store.setUnlockLengths('five');
    store.setUnlockWay(laps);
    expect(store.get().doc.settings.unlockLengths).toBeUndefined();
    expect(store.get().doc.settings.unlockWay).toBeUndefined();
    expect(phone.refreshScreens).not.toHaveBeenCalled();
  });

  it('with Pro they change, the lock screens are written again, and the day is not registered again', async () => {
    const phone = fakePhone();
    const { store } = load(phone, saved(30), fakeAsk(), plugIn);
    await store.start();
    store.setPro(true, true);
    jest.advanceTimersByTime(60_000);
    const registered = (phone.applyPlan as jest.Mock).mock.calls.length;
    store.setUnlockLengths('ten');
    expect(phone.refreshScreens).toHaveBeenLastCalledWith(expect.objectContaining({ unlockLengths: 'ten' }), 0);
    store.setUnlockWay(laps);
    expect(phone.refreshScreens).toHaveBeenLastCalledWith(expect.objectContaining({ unlockWay: 'laps', unlockLengths: 'ten' }), 0);
    jest.advanceTimersByTime(5000);
    expect((phone.applyPlan as jest.Mock).mock.calls.length).toBe(registered);
    // Back on the defaults nothing is written down.
    store.setUnlockLengths('shorter');
    store.setUnlockWay('sums');
    expect('unlockLengths' in store.get().doc.settings).toBe(false);
    expect('unlockWay' in store.get().doc.settings).toBe(false);
    expect(phone.refreshScreens).toHaveBeenLastCalledWith(expect.not.objectContaining({ unlockWay: expect.anything() }), 0);
  });

  it('push-ups, the first way after sums, need Pro; with it they are chosen and the lock screens say push-ups', async () => {
    // A test build: push-ups are not in the App Store copy yet.
    const phone = fakePhone();
    phone.DEV_TOOLS = true;
    const { store } = load(phone, saved(30));
    await store.start();
    store.setPro(false, true);
    store.setUnlockWay('pushUps');
    expect(store.get().doc.settings.unlockWay).toBeUndefined();
    store.setPro(true, true);
    store.setUnlockWay('pushUps');
    expect(store.get().doc.settings.unlockWay).toBe('pushUps');
    expect(phone.refreshScreens).toHaveBeenLastCalledWith(expect.objectContaining({ unlockWay: 'pushUps' }), 0);
    // A refund: sums again.
    store.setPro(false, true);
    expect(store.get().doc.settings.unlockWay).toBeUndefined();
  });

  it('a way that is not in the App Store copy yet can be chosen in a test build only, and a saved one goes back to sums', async () => {
    // The App Store copy: the fake phone has no developer tools.
    const phone = fakePhone();
    const { store } = load(phone, withChoice(30, { unlockWay: 'pushUps', unlockLengths: 'five' }));
    await store.start();
    // Dropped on starting, before Pro's answer is known: this is not about Pro. The lengths stay.
    expect('unlockWay' in store.get().doc.settings).toBe(false);
    expect(store.get().doc.settings.unlockLengths).toBe('five');
    expect(phone.refreshScreens).toHaveBeenLastCalledWith(expect.not.objectContaining({ unlockWay: expect.anything() }), 0);
    store.setPro(true, true);
    store.setUnlockWay('pushUps');
    expect(store.get().doc.settings.unlockWay).toBeUndefined();

    // A test build keeps it, and lets it be chosen.
    const test = fakePhone();
    test.DEV_TOOLS = true;
    const second = load(test, withChoice(30, { unlockWay: 'pushUps' }));
    await second.store.start();
    second.store.setPro(true, true);
    expect(second.store.get().doc.settings.unlockWay).toBe('pushUps');
    second.store.setUnlockWay('typing');
    expect(second.store.get().doc.settings.unlockWay).toBe('typing');
  });

  describe('a tag', () => {
    const TAG = '04A1B2C3D4E5F6';
    // A test build on an iPhone: the tag is not in the App Store copy yet, and needs an NFC reader.
    // The tag as it will work once it launches: "coming soon" (ways.ts, `soon`) is lifted for these.
    const withReader = (nfc: boolean) => () => {
      jest.doMock('@/platform/tag', () => ({ TAG_AVAILABLE: nfc }));
      // eslint-disable-next-line @typescript-eslint/no-require-imports
      const ways = require('@/domain/ways') as typeof import('@/domain/ways');
      (ways.WAYS.tag as { soon?: boolean }).soon = false;
    };
    const testPhone = () => {
      const phone = fakePhone();
      phone.DEV_TOOLS = true;
      return phone;
    };

    it('is chosen by pairing one, with Pro; it cannot be chosen with no tag paired', async () => {
      const phone = testPhone();
      const { store } = load(phone, saved(30), fakeAsk(), withReader(true));
      await store.start();
      store.setPro(false, true);
      store.pairTag(TAG);
      expect(store.get().doc.settings.tagId).toBeUndefined();
      store.setPro(true, true);
      store.setUnlockWay('tag');
      expect(store.get().doc.settings.unlockWay).toBeUndefined();
      store.pairTag('not a tag');
      expect(store.get().doc.settings.tagId).toBeUndefined();
      // Pairing keeps the tag's number and makes the tag the way; the lock screens say so.
      store.pairTag('04:a1:b2:c3:d4:e5:f6');
      expect(store.get().doc.settings).toMatchObject({ unlockWay: 'tag', tagId: TAG });
      expect(phone.refreshScreens).toHaveBeenLastCalledWith(expect.objectContaining({ unlockWay: 'tag', tagId: TAG }), 0);
      // Another way, and back again: the tag is still paired.
      store.setUnlockWay('sums');
      expect(store.get().doc.settings.tagId).toBe(TAG);
      expect('unlockWay' in store.get().doc.settings).toBe(false);
      store.setUnlockWay('tag');
      expect(store.get().doc.settings.unlockWay).toBe('tag');
    });

    it('cannot be paired or swapped while the battery is empty', async () => {
      const { store } = load(testPhone(), withChoice(180, { unlockWay: 'tag', tagId: TAG }), fakeAsk(), withReader(true));
      await store.start();
      store.setPro(true, true);
      store.pairTag('04FFEEDDCCBBAA');
      expect(store.get().doc.settings.tagId).toBe(TAG);
      store.setUnlockWay('sums');
      expect(store.get().doc.settings.unlockWay).toBe('tag');
    });

    it('goes back to sums on a device that cannot read tags, and cannot be paired there', async () => {
      const phone = testPhone();
      const { store } = load(phone, withChoice(30, { unlockWay: 'tag', tagId: TAG }), fakeAsk(), withReader(false));
      await store.start();
      store.setPro(true, true);
      expect('unlockWay' in store.get().doc.settings).toBe(false);
      store.pairTag(TAG);
      store.setUnlockWay('tag');
      expect('unlockWay' in store.get().doc.settings).toBe(false);
    });
  });

  it('they are closed while the battery is empty', async () => {
    const { store } = load(fakePhone(), saved(180), fakeAsk(), plugIn);
    await store.start();
    store.setPro(true, true);
    store.setUnlockLengths('five');
    store.setUnlockWay(laps);
    expect(store.get().doc.settings.unlockLengths).toBeUndefined();
    expect(store.get().doc.settings.unlockWay).toBeUndefined();
  });

  it('a choice that needs Pro goes back to the free one once Pro is known to be gone, and the lock screens say so', async () => {
    const phone = fakePhone();
    const { store } = load(phone, withChoice(30, { unlockWay: 'laps', unlockLengths: 'five' }), fakeAsk(), plugIn);
    await store.start();
    // Until Pro's saved answer is read, nothing is taken away.
    store.setPro(false, false);
    expect(store.get().doc.settings).toMatchObject({ unlockWay: 'laps', unlockLengths: 'five' });
    store.setPro(true, true);
    expect(store.get().doc.settings).toMatchObject({ unlockWay: 'laps', unlockLengths: 'five' });
    (phone.refreshScreens as jest.Mock).mockClear();
    // A refund.
    store.setPro(false, true);
    expect('unlockWay' in store.get().doc.settings).toBe(false);
    expect('unlockLengths' in store.get().doc.settings).toBe(false);
    expect(phone.refreshScreens).toHaveBeenCalledTimes(1);
    expect(phone.refreshScreens).toHaveBeenLastCalledWith(expect.not.objectContaining({ unlockLengths: expect.anything() }), 0);
    // Nothing more to take away the next time the answer comes in.
    store.setPro(false, true);
    expect(phone.refreshScreens).toHaveBeenCalledTimes(1);
  });
});

describe('essentials that wait for the recharge', () => {
  it('the first look at a battery starts what waits for it, once, and treats it as a change of picks', async () => {
    const phone = fakePhone();
    phone.startWaitingPicks = jest.fn(() => true);
    phone.picksAfter = jest.fn(() => true);
    const { store } = load(phone, saved(60));
    await store.start();
    expect(phone.startWaitingPicks).toHaveBeenCalledTimes(1);
    expect(phone.startWaitingPicks).toHaveBeenCalledWith(true);
    expect(phone.picksAfter).toHaveBeenCalled();
    expect(store.get().doc.day.essentialsNoted).toBe(true);
    // Not again on the same battery.
    store.tick(new Date());
    jest.advanceTimersByTime(60_000);
    store.tick(new Date());
    expect(phone.startWaitingPicks).toHaveBeenCalledTimes(1);
  });

  it('a battery already looked at is left alone', async () => {
    const phone = fakePhone();
    const raw = saved(60);
    const { store } = load(phone, { ...raw, day: { ...raw.day, essentialsNoted: true } });
    await store.start();
    store.tick(new Date());
    expect(phone.startWaitingPicks).not.toHaveBeenCalled();
  });

  it('the recharge starts them again for the new battery', async () => {
    jest.setSystemTime(new Date(2026, 10, 20, 9, 0));
    const phone = fakePhone();
    const raw = saved(60);
    const { store } = load(phone, { ...raw, day: { ...raw.day, essentialsNoted: true } });
    await store.start();
    expect(phone.startWaitingPicks).not.toHaveBeenCalled();
    jest.setSystemTime(new Date(2026, 10, 21, 6, 1));
    store.tick(new Date());
    expect(store.get().doc.day.periodStart).toBe(new Date(2026, 10, 21, 6, 0).toISOString());
    expect(phone.startWaitingPicks).toHaveBeenCalledTimes(1);
    expect(store.get().doc.day.essentialsNoted).toBe(true);
  });

  it('a new essential waits on an ordinary day, and starts at once on setup\'s own day or under a pass', async () => {
    const phone = fakePhone();
    const { store } = load(phone, saved(60));
    await store.start();
    store.essentialsClosed();
    expect(phone.essentialsAfter).toHaveBeenLastCalledWith(false);

    const first = fakePhone();
    const raw = saved(60);
    const day1 = load(first, { ...raw, day: { ...raw.day, firstDay: true } });
    await day1.store.start();
    day1.store.essentialsClosed();
    expect(first.essentialsAfter).toHaveBeenLastCalledWith(true);

    const pass = fakePhone();
    const empty = load(pass, saved(180));
    await empty.store.start();
    expect(empty.store.usePass()).toBe(true);
    empty.store.essentialsClosed();
    expect(pass.essentialsAfter).toHaveBeenLastCalledWith(true);
  });

  it('using a pass starts the ones that wait: a pass skips the wait', async () => {
    const phone = fakePhone();
    const raw = saved(180);
    const { store } = load(phone, { ...raw, day: { ...raw.day, essentialsNoted: true } });
    await store.start();
    phone.startWaitingPicks = jest.fn(() => true);
    phone.picksAfter = jest.fn(() => true);
    expect(store.usePass()).toBe(true);
    expect(phone.startWaitingPicks).toHaveBeenCalledWith(false);
    expect(phone.picksAfter).toHaveBeenCalled();
    // The pass has the apps open: the covers are not put back up for the new list.
    expect(phone.coverAgain).toHaveBeenLastCalledWith(false, expect.anything(), expect.any(Number));
  });

  it('a recharge that passed while Apple\'s list was open comes first', async () => {
    jest.setSystemTime(new Date(2026, 10, 20, 23, 0));
    const phone = fakePhone();
    const order: string[] = [];
    phone.startWaitingPicks = jest.fn(() => {
      order.push('day');
      return false;
    });
    phone.essentialsAfter = jest.fn(() => {
      order.push('picked');
      return 0;
    });
    const raw = saved(60);
    const { store } = load(phone, { ...raw, day: { ...raw.day, essentialsNoted: true } });
    await store.start();
    jest.setSystemTime(new Date(2026, 10, 21, 6, 0, 30));
    store.essentialsClosed();
    expect(order).toEqual(['day', 'picked']);
  });

  it('a phone that throws while starting them is tried again on the next look', async () => {
    const phone = fakePhone();
    let broken = true;
    phone.startWaitingPicks = jest.fn(() => {
      if (broken) throw new Error('native module gone');
      return false;
    });
    const { store } = load(phone, saved(60));
    await store.start();
    expect(store.get().state).toBe('ready');
    expect(store.get().doc.day.essentialsNoted).toBeUndefined();
    broken = false;
    store.tick(new Date());
    expect(store.get().doc.day.essentialsNoted).toBe(true);
  });
});

describe('the morning check-in', () => {
  it('switched on today, it waits for the next recharge, then locks the apps until it is done', async () => {
    jest.setSystemTime(new Date(2026, 10, 20, 22, 0));
    const phone = fakePhone();
    const { store } = load(phone, saved(30));
    await store.start();
    store.switchMorning(true);
    expect(store.morningDue()).toBe(false);
    expect(phone.coverMorningNow).not.toHaveBeenCalled();
    // The phone is told about it ahead, for the recharge.
    expect(phone.applyMorning).toHaveBeenLastCalledWith(expect.objectContaining({ on: true }), false, expect.anything(), false);
    jest.setSystemTime(new Date(2026, 10, 21, 6, 1));
    store.tick(new Date());
    expect(store.morningDue()).toBe(true);
    expect(phone.coverMorningNow).toHaveBeenCalledWith('list');
    expect(phone.holdMorning).toHaveBeenLastCalledWith('list');
    store.finishMorning();
    expect(store.morningDue()).toBe(false);
    expect(store.get().doc.day.morningDone).toBe(true);
    expect(phone.holdMorning).toHaveBeenLastCalledWith(null);
    // The morning's cover comes off: the battery has charge, so nothing goes back up.
    expect(phone.coverAgain).toHaveBeenLastCalledWith(false, expect.anything(), 0);
  });

  it('a test build can put it up at once, and an emergency pass gets past it', async () => {
    const phone = fakePhone();
    const { store } = load(phone, saved(30));
    await store.start();
    store.tryMorningNow();
    expect(store.morningDue()).toBe(true);
    expect(phone.coverMorningNow).toHaveBeenCalledWith('list');
    expect(store.usePass()).toBe(true);
    expect(store.morningDue()).toBe(false);
  });

  it('never locks while nothing is counted', async () => {
    const phone = fakePhone();
    phone.isOn = jest.fn(() => false);
    const { store } = load(phone, saved(30));
    await store.start();
    store.tryMorningNow();
    expect(store.morningDue()).toBe(false);
    expect(phone.coverMorningNow).not.toHaveBeenCalled();
  });
});

describe('Make it harder', () => {
  const hard = { on: true, openMinutes: 10, whileInUse: true, growing: true, opensADay: 3 };

  it('waits for the recharge to make it easier, and starts harder at once', async () => {
    jest.setSystemTime(new Date(2026, 10, 20, 22, 0));
    const raw = saved(30);
    const { store } = load(fakePhone(), { ...raw, settings: { ...raw.settings, askFirst: hard } });
    await store.start();
    store.setPro(true, true);
    store.setHarder({ growing: false });
    expect(store.get().doc.settings.askFirst).toMatchObject({ growing: true, easier: { growing: false } });
    store.setHarder({ restMinutes: 15 });
    expect(store.get().doc.settings.askFirst?.restMinutes).toBe(15);
    jest.setSystemTime(new Date(2026, 10, 21, 6, 1));
    store.tick(new Date());
    expect(store.get().doc.settings.askFirst).toEqual({ on: true, openMinutes: 10, whileInUse: true, opensADay: 3, restMinutes: 15 });
  });

  it('makes it easier at once on the day setup finished in', async () => {
    const raw = saved(30);
    const { store } = load(fakePhone(), { ...raw, settings: { ...raw.settings, askFirst: hard }, day: { ...raw.day, firstDay: true } });
    await store.start();
    store.setPro(true, true);
    store.setHarder({ opensADay: 0 });
    expect(store.get().doc.settings.askFirst).toEqual({ on: true, openMinutes: 10, whileInUse: true, growing: true });
  });

  it('an emergency pass starts what was waiting', async () => {
    const raw = saved(30);
    const { store } = load(fakePhone(), { ...raw, settings: { ...raw.settings, askFirst: hard } });
    await store.start();
    store.setPro(true, true);
    store.setHarder({ growing: false });
    expect(store.usePass()).toBe(true);
    expect(store.get().doc.settings.askFirst).toEqual({ on: true, openMinutes: 10, whileInUse: true, opensADay: 3 });
  });
});

describe('Second thought opens, app by app', () => {
  it('grows each app\'s sums from its own opens, and starts over at the recharge', async () => {
    jest.setSystemTime(new Date(2026, 10, 20, 22, 0));
    const ask = fakeAsk();
    let tapped = 'app-a';
    ask.tappedKey = jest.fn(() => tapped);
    const raw = saved(30);
    const { store } = load(fakePhone(), { ...raw, settings: { ...raw.settings, askFirst: { on: true, openMinutes: 10, whileInUse: true, growing: true } } }, ask);
    await store.start();
    store.setPro(true, true);
    await store.openAskFirst();
    await store.openAskFirst();
    expect(store.askGate()).toEqual({ kind: 'ok', sums: 3 });
    tapped = 'app-b';
    expect(store.askGate()).toEqual({ kind: 'ok', sums: 1 });
    await store.openAskFirst();
    expect(store.get().doc.day.askOpensBy).toEqual({ 'app-a': 2, 'app-b': 1 });
    jest.setSystemTime(new Date(2026, 10, 21, 6, 1));
    store.tick(new Date());
    tapped = 'app-a';
    expect(store.askGate()).toEqual({ kind: 'ok', sums: 1 });
  });
});

describe('one rule for loosening: at the recharge, or at once on setup day and during a pass', () => {
  const ask = { on: true, openMinutes: 10, whileInUse: true };

  it('switching Second thought off waits for the recharge', async () => {
    jest.setSystemTime(new Date(2026, 10, 20, 22, 0));
    const fake = fakeAsk();
    const raw = saved(30);
    const { store } = load(fakePhone(), { ...raw, settings: { ...raw.settings, askFirst: ask } }, fake);
    await store.start();
    store.setPro(true, true);
    store.switchAsk(false);
    expect(store.get().doc.settings.askFirst).toEqual({ ...ask, offAtRecharge: true });
    jest.setSystemTime(new Date(2026, 10, 21, 6, 1));
    store.tick(new Date());
    expect(store.get().doc.settings.askFirst).toEqual({ ...ask, on: false });
  });

  it('an emergency pass lets it go off at once, and starts what was waiting', async () => {
    const raw = saved(30);
    const { store } = load(fakePhone(), { ...raw, settings: { ...raw.settings, askFirst: ask, nextGoalMinutes: 240 } });
    await store.start();
    store.setPro(true, true);
    store.switchAsk(false);
    expect(store.get().doc.settings.askFirst?.on).toBe(true);
    expect(store.usePass()).toBe(true);
    expect(store.get().doc.settings.askFirst?.on).toBe(false);
    expect(store.get().doc.settings.goalMinutes).toBe(240);
    store.switchAsk(true);
    store.switchAsk(false);
    expect(store.get().doc.settings.askFirst).toEqual({ ...ask, on: false });
  });

  it('taking apps off Second thought\'s list waits for the recharge; on setup day and during a pass it is at once', async () => {
    jest.setSystemTime(new Date(2026, 10, 20, 22, 0));
    const phone = fakePhone();
    const fake = fakeAsk();
    const raw = saved(30);
    const { store } = load(phone, { ...raw, settings: { ...raw.settings, askFirst: ask } }, fake);
    await store.start();
    store.setPro(true, true);
    store.askPicksClosed();
    expect(phone.askAfter).toHaveBeenLastCalledWith(false);
    // The new battery's first look starts the waiting list, once it began after the choice, and the list is covered as it now is.
    expect(phone.startWaitingAsk).toHaveBeenLastCalledWith(new Date(2026, 10, 20, 6, 0).getTime());
    phone.startWaitingAsk = jest.fn(() => true);
    fake.applyAskFirst = jest.fn(async () => {});
    jest.setSystemTime(new Date(2026, 10, 21, 6, 1));
    store.tick(new Date());
    expect(phone.startWaitingAsk).toHaveBeenCalledWith(new Date(2026, 10, 21, 6, 0).getTime());
    expect(fake.applyAskFirst).toHaveBeenCalled();
    // An emergency pass: the choice is free, and whatever waits starts before the list opens.
    phone.startWaitingAsk = jest.fn(() => false);
    expect(store.usePass()).toBe(true);
    expect(phone.startWaitingAsk).toHaveBeenCalledWith();
    expect((phone.startWaitingAsk as jest.Mock).mock.invocationCallOrder[0]).toBeLessThan((fake.openAsk as jest.Mock).mock.invocationCallOrder[0]);
    store.askPicksClosed();
    expect(phone.askAfter).toHaveBeenLastCalledWith(true);
  });

  it('setup day takes apps off Second thought\'s list at once', async () => {
    const phone = fakePhone();
    const raw = saved(30);
    const { store } = load(phone, { ...raw, settings: { ...raw.settings, askFirst: ask }, day: { ...raw.day, firstDay: true } });
    await store.start();
    store.setPro(true, true);
    store.askPicksClosed();
    expect(phone.askAfter).toHaveBeenLastCalledWith(true);
  });

  it('switched back on, a choice of no apps that was waiting is dropped', async () => {
    const phone = fakePhone();
    const raw = saved(30);
    const { store } = load(phone, { ...raw, settings: { ...raw.settings, askFirst: ask } });
    await store.start();
    store.setPro(true, true);
    phone.askAfter = jest.fn(() => 0);
    store.askPicksClosed();
    expect(store.get().doc.settings.askFirst).toEqual({ ...ask, offAtRecharge: true });
    store.switchAsk(true);
    expect(phone.keepAskList).toHaveBeenCalledTimes(1);
    expect(store.get().doc.settings.askFirst).toEqual(ask);
    store.switchAsk(false);
    expect(phone.keepAskList).toHaveBeenCalledTimes(1);
  });

  it('a new recharge time starts at once while a pass runs', async () => {
    const raw = saved(30);
    const { store } = load(fakePhone(), raw);
    await store.start();
    store.setPro(true, true);
    expect(store.usePass()).toBe(true);
    store.stepRecharge(1);
    expect(store.get().doc.settings.rechargeMinute).toBe(390);
    expect(store.get().doc.settings.nextRechargeMinute).toBeUndefined();
  });
});

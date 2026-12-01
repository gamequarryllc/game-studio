/**
 * The "Ask first" list on the phone (see src/domain/askFirst.ts for the rules).
 * Kept apart from the battery's counting: it only covers its own picks, shows
 * its own screen and runs its own timer. It never reads the phone's reports.
 */

import { Platform } from 'react-native';
import * as DeviceActivity from 'react-native-device-activity';
import type { Action, ShieldActions, ShieldConfiguration } from 'react-native-device-activity';

import {
  ASK_ID,
  ASK_IDLE,
  ASK_OPEN,
  ASK_USE,
  ASK_WATCH,
  IDLE_MINUTES,
  IDLE_SPAN_MINUTES,
  USE_CAP_MINUTES,
  askNotice,
  askShieldCopy,
  idleWindow,
  openChoice,
  openSpan,
  openUntil,
  tickOfUse,
  usedWindow,
  type AskFirst,
  type OpenChoice,
} from '@/domain/askFirst';
import { SHORTEST_WATCH_MINUTES, rgbOf, spanOf, topUpWindow } from '@/domain/monitorPlan';

import { forget, readNumber, save } from './saved';

const AVAILABLE = Platform.OS === 'ios' && DeviceActivity.isAvailable();
const SELECTION = { activitySelectionId: ASK_ID };

/**
 * The one app whose lock screen was tapped, saved by the phone as a list of
 * its own when "Solve one sum" is pressed (the library patch,
 * plainlimitNoteTapped), with the time under `TAPPED_AT`. The id must not be
 * part of any activity's name: the phone would then take it for a list with a
 * screen of its own.
 */
export const TAPPED_ID = 'plainlimit-tapped';
const TAPPED_AT = 'plainlimit_tappedAt';
/** A tap older than this is not the one the sum is for: the whole list opens instead. */
const TAPPED_FRESH_MS = 10 * 60_000;

/** Where the library looks for the screen and buttons of an app on a given list. */
const LOOK_KEY = `shieldConfigurationForSelection_${ASK_ID}`;
const BUTTONS_KEY = `shieldActionsForSelection_${ASK_ID}`;

function picked(): number {
  if (!AVAILABLE) return 0;
  try {
    const meta = DeviceActivity.activitySelectionMetadata(SELECTION);
    // The native side spells it webdomainCount, the type webDomainCount (see screenTime.ts, sitesIn).
    const sites = (meta as { webDomainCount?: number; webdomainCount?: number } | null)?.webDomainCount ?? (meta as { webdomainCount?: number } | null)?.webdomainCount ?? 0;
    return meta ? meta.applicationCount + meta.categoryCount + sites : 0;
  } catch {
    return 0;
  }
}

/**
 * Second thought is part of Pro. The store says here whether it may run
 * (store.ts, `setPro`); while it may not, the list counts as off whatever its
 * switch says, so its cover and screen come off the phone and stay off. True
 * until the store has spoken, so a start of the app never takes them off for
 * a moment before Pro's answer has been read.
 */
let allowed = true;
export function allowAskFirst(on: boolean): void {
  allowed = on;
}

/**
 * While the morning check-in is up (src/domain/morning.ts) the list's own
 * screen is held back, so its apps show the morning's screen like every other
 * app; the list stays covered. The store says when (store.ts, `syncMorning`).
 */
let screenHeld = false;
export function holdAskScreen(on: boolean): void {
  screenHeld = on;
}

/** On, with something picked, and allowed to run. */
export function askActive(askFirst: AskFirst | undefined): boolean {
  return allowed && askFirst?.on === true && picked() > 0;
}

/** Every timer the list runs after a sum. */
const OPEN_TIMERS = [ASK_OPEN, ASK_IDLE, ASK_USE];
/** What the phone does when an open stretch is over: cover the list again, and stop the stretch's timers. */
const COVER_AGAIN: Action[] = [
  { type: 'blockSelection', familyActivitySelectionId: ASK_ID },
  { type: 'stopMonitoring', activityNames: OPEN_TIMERS },
];

/**
 * When the list is open until, after a sum (0 when it isn't). Under "While I
 * use it" the phone covers the list again by itself once it has gone unused,
 * and stops the stretch's timers as it does: so there the list is only still
 * open while the phone still holds the timer.
 */
export function askOpenUntil(now = Date.now()): number {
  const until = readNumber('askOpenUntil');
  if (until <= now) return 0;
  if (readNumber('askOpenInUse') === 1 && AVAILABLE) {
    try {
      if (!DeviceActivity.getActivities().includes(ASK_OPEN)) return 0;
    } catch {
      // Taken as still open: the timer covers it again at the latest.
    }
  }
  return until;
}

/** For the phone to run when it takes every cover off at the recharge: put this list's cover back. */
export function askCoverActions(askFirst: AskFirst | undefined): Action[] {
  return askActive(askFirst) ? [{ type: 'blockSelection', familyActivitySelectionId: ASK_ID }] : [];
}

/** Covers the list again right away, unless it is open after a sum. Called after the app takes every cover off. */
export function coverAskAgain(askFirst: AskFirst | undefined): void {
  if (!AVAILABLE || !askActive(askFirst) || askOpenUntil() > 0) return;
  try {
    DeviceActivity.blockSelection(SELECTION, 'plainlimit-ask');
  } catch {
    // Put back the next time the app comes to the front.
  }
}

function writeScreen(open: OpenChoice, battery: AskBattery, askFirst: AskFirst) {
  const copy = askShieldCopy(open, battery.recharge, battery.empty, askFirst.growing === true);
  const notice = askNotice();
  const look: ShieldConfiguration = {
    title: copy.title,
    subtitle: copy.line,
    primaryButtonLabel: copy.primary,
    secondaryButtonLabel: copy.secondary,
    backgroundColor: rgbOf('#15181A'),
    backgroundBlurStyle: DeviceActivity.UIBlurEffectStyle.systemMaterialDark,
    titleColor: rgbOf('#F4F5F2'),
    subtitleColor: rgbOf('#D6D9DC'),
    iconSystemName: 'hand.raised',
    iconTint: rgbOf('#F4F5F2'),
    primaryButtonBackgroundColor: rgbOf('#F4F5F2'),
    primaryButtonLabelColor: rgbOf('#10120F'),
    secondaryButtonLabelColor: rgbOf('#F4F5F2'),
  };
  const buttons: ShieldActions = {
    primary: { behavior: 'close', actions: [] },
    secondary: {
      behavior: 'close',
      actions: [
        // The phone notes which app this was, so the sum can open just it (`openAsk`), and so each app counts its own opens (`tappedKey`).
        { type: 'plainlimitNoteTapped', selectionId: TAPPED_ID } as unknown as Action,
        { type: 'sendNotification', payload: { title: notice.title, body: notice.body, sound: 'default', interruptionLevel: 'active', userInfo: { route: notice.route } } },
      ],
    },
  };
  DeviceActivity.userDefaultsSet(LOOK_KEY, look);
  DeviceActivity.userDefaultsSet(BUTTONS_KEY, buttons);
}

/** What the list's screen needs to know about the battery (askShieldCopy). */
export interface AskBattery {
  empty: boolean;
  /** The recharge time, "6:00 AM". */
  recharge: string;
}

/**
 * Puts the list's screen and cover in place, or takes them away when the list
 * is off or empty. Safe to repeat. Taking the cover away also uncovers an app
 * on both lists, so the caller covers the battery's apps again if it is empty.
 */
export async function applyAskFirst(askFirst: AskFirst | undefined, battery: AskBattery): Promise<void> {
  if (!AVAILABLE) return;
  try {
    if (!askActive(askFirst)) {
      DeviceActivity.stopMonitoring([ASK_WATCH, ...OPEN_TIMERS]);
      DeviceActivity.unblockSelection(SELECTION, 'plainlimit-ask');
      DeviceActivity.userDefaultsRemove(LOOK_KEY);
      DeviceActivity.userDefaultsRemove(BUTTONS_KEY);
      forget('askOpenUntil');
      forget('askOpenInUse');
      return;
    }
    writeScreen(openChoice(askFirst as AskFirst), battery, askFirst as AskFirst);
    // The phone shows a list's own screen only while an activity named for it runs. Held back during the morning check-in.
    if (screenHeld) DeviceActivity.stopMonitoring([ASK_WATCH]);
    else if (!DeviceActivity.getActivities().includes(ASK_WATCH)) {
      await DeviceActivity.startMonitoring(ASK_WATCH, { intervalStart: { hour: 0, minute: 0 }, intervalEnd: { hour: 23, minute: 59 }, repeats: true }, []);
    }
    if (askOpenUntil() === 0) DeviceActivity.blockSelection(SELECTION, 'plainlimit-ask');
  } catch {
    // Tried again the next time the app comes to the front.
  }
}

/** Stops the list altogether (counting turned off). */
export function stopAskFirst(): void {
  if (!AVAILABLE) return;
  try {
    DeviceActivity.stopMonitoring([ASK_WATCH, ...OPEN_TIMERS]);
    DeviceActivity.unblockSelection(SELECTION, 'plainlimit-ask');
    forget('askOpenUntil');
    forget('askOpenInUse');
  } catch {
    // Nothing more to do.
  }
}

/**
 * "Until I leave it" (askFirst.ts in the domain): has the phone cover the list
 * again once it has gone unused for `IDLE_MINUTES`, even with Plainlimit
 * closed. Two registrations:
 * - `ASK_IDLE`, a timer that starts `IDLE_MINUTES` from now. Its start covers
 *   the list (the phone reports a start the first time it is used after the
 *   start, so a phone left lying is covered as it is picked up again).
 * - `ASK_USE`, a checkpoint at every minute the list is used. Each one stops
 *   `ASK_IDLE` and starts it again `IDLE_MINUTES` on, from the phone's own
 *   extension. There are `USE_CAP_MINUTES` of them, and `ASK_OPEN` ends then
 *   too, so one sum never keeps the list open for longer than that.
 * If the phone refuses either, the list is not left open on a timer that
 * can't be put off: `false` and the caller opens it for the chosen minutes.
 */
async function coverWhenUnused(now: Date, until: Date): Promise<boolean> {
  try {
    const token = DeviceActivity.getFamilyActivitySelectionId(ASK_ID);
    if (!token) return false;
    const minute = 60_000;
    const putOff: Action[] = [
      { type: 'stopMonitoring', activityNames: [ASK_IDLE] },
      { type: 'startMonitoring', activityName: ASK_IDLE, deviceActivityEvents: [], intervalStartDelayMs: IDLE_MINUTES * minute, intervalEndDelayMs: (IDLE_MINUTES + IDLE_SPAN_MINUTES) * minute },
    ];
    const ticks = Array.from({ length: USE_CAP_MINUTES }, (_, i) => i + 1);
    for (const minutes of ticks) {
      DeviceActivity.configureActions({ activityName: ASK_USE, callbackName: 'eventDidReachThreshold', eventName: tickOfUse(minutes), actions: putOff });
    }
    DeviceActivity.userDefaultsClearWithPrefix(`events_${ASK_USE}`);
    DeviceActivity.userDefaultsClearWithPrefix(`events_${ASK_IDLE}`);
    DeviceActivity.configureActions({ activityName: ASK_IDLE, callbackName: 'intervalDidStart', actions: COVER_AGAIN });
    const idle = idleWindow(now);
    await DeviceActivity.startMonitoring(ASK_IDLE, { intervalStart: idle.start, intervalEnd: idle.end, repeats: false }, []);
    const used = usedWindow(now, until, SHORTEST_WATCH_MINUTES);
    await DeviceActivity.startMonitoring(
      ASK_USE,
      { intervalStart: used.start, intervalEnd: used.end, repeats: true },
      // Only use from here on counts, not what was used earlier in the stretch.
      ticks.map((minutes) => ({ eventName: tickOfUse(minutes), familyActivitySelection: token, threshold: spanOf(minutes), includesPastActivity: false })),
    );
    const held = DeviceActivity.getActivities();
    if (held.includes(ASK_IDLE) && held.includes(ASK_USE)) return true;
  } catch {
    // Falls through: opened for the chosen minutes instead.
  }
  try {
    DeviceActivity.stopMonitoring([ASK_IDLE, ASK_USE]);
  } catch {
    // Nothing more to do.
  }
  return false;
}

/** An open stretch: until when at the latest, and whether it is "Until I leave it" (covered again sooner, once the list goes unused). */
export interface AskOpen {
  until: Date;
  inUse: boolean;
  /** Only the app whose lock screen was tapped was opened, not the whole list. */
  justTapped?: boolean;
}

/** Whether the phone noted a tap on a lock screen of the list a moment ago (`TAPPED_ID`). */
function freshTap(now: number): boolean {
  try {
    const at = DeviceActivity.userDefaultsGet<number>(TAPPED_AT);
    return typeof at === 'number' && at <= now + 60_000 && now - at < TAPPED_FRESH_MS && !!DeviceActivity.getFamilyActivitySelectionId(TAPPED_ID);
  } catch {
    return false;
  }
}

/**
 * A short name for the app the sum is for, so each app counts its own opens
 * (askFirst.ts, `opensOf`): made from the phone's sealed note of the app
 * tapped, which is the same each time for the same app. Plainlimit never
 * learns which app it is. `list` where no fresh tap was noted (and in the web
 * preview).
 */
export function tappedKey(now = Date.now()): string {
  if (!AVAILABLE || !freshTap(now)) return 'list';
  try {
    const token = DeviceActivity.getFamilyActivitySelectionId(TAPPED_ID);
    return typeof token === 'string' && token ? `app-${shortHash(token)}` : 'list';
  } catch {
    return 'list';
  }
}

/** FNV-1a, 32 bits, in hex: short and the same for the same text. */
export function shortHash(text: string): string {
  let h = 0x811c9dc5;
  for (let i = 0; i < text.length; i++) {
    h ^= text.charCodeAt(i);
    h = Math.imul(h, 0x01000193) >>> 0;
  }
  return h.toString(16).padStart(8, '0');
}

/**
 * What the sum will open, as the sum's screen says it: just the app tapped
 * (a fresh tap noted, and the whole list not chosen), or the whole list.
 */
export function opensJustTapped(askFirst: AskFirst, now = Date.now()): boolean {
  if (askFirst.wholeList) return false;
  if (!AVAILABLE) return true;
  return freshTap(now);
}

/**
 * When the list was last covered again after an open (0 while it is open, or
 * when it never was). For a number of minutes, that is the end the phone was
 * given. "Until I leave it" ends sooner, when the phone sees the list go
 * unused: the time the phone noted for that (the library notes each report as
 * `events_<activity>_<callback>`).
 */
export function askClosedAt(now = Date.now()): number {
  const opened = readNumber('askOpenedAt');
  if (opened <= 0 || askOpenUntil(now) > 0) return 0;
  const planned = readNumber('askOpenUntil');
  if (readNumber('askOpenInUse') !== 1) return Math.min(planned, now);
  let closed = 0;
  if (AVAILABLE) {
    for (const key of [`events_${ASK_IDLE}_intervalDidStart`, `events_${ASK_OPEN}_intervalDidEnd`]) {
      try {
        const at = DeviceActivity.userDefaultsGet<number>(key);
        // A report from the stopping of the timers as this stretch began comes within seconds of the open.
        if (typeof at === 'number' && at > opened + 5_000 && at <= now) closed = Math.max(closed, at);
      } catch {
        // Not noted: taken from the open below.
      }
    }
  }
  return closed > 0 ? closed : Math.min(planned, now);
}

/**
 * After the sum: uncovers the list and has the phone cover it again when the
 * open stretch ends, even if Plainlimit is closed by then. Returns the open
 * stretch, or null if the phone refused.
 */
export async function openAsk(askFirst: AskFirst, nextRechargeMs: number, now = new Date(), whole = false): Promise<AskOpen | null> {
  if (!AVAILABLE) {
    save('askOpenedAt', now.getTime());
    const until = openUntil(now, openSpan(askFirst), nextRechargeMs);
    save('askOpenUntil', until.getTime());
    save('askOpenInUse', askFirst.whileInUse === true ? 1 : 0);
    return { until, inUse: askFirst.whileInUse === true, justTapped: !whole && !askFirst.wholeList };
  }
  // Only the app tapped, where the phone noted one a moment ago; otherwise, and for an emergency pass, the whole list.
  const justTapped = !whole && !askFirst.wholeList && freshTap(now.getTime());
  try {
    DeviceActivity.stopMonitoring(OPEN_TIMERS);
    // "Until I leave it": the timers that cover it again once it goes unused. Without them it opens for the chosen minutes.
    const inUse = askFirst.whileInUse === true && (await coverWhenUnused(now, openUntil(now, USE_CAP_MINUTES, nextRechargeMs)));
    const until = openUntil(now, inUse ? USE_CAP_MINUTES : askFirst.openMinutes, nextRechargeMs);
    DeviceActivity.configureActions({ activityName: ASK_OPEN, callbackName: 'intervalDidEnd', actions: COVER_AGAIN });
    // The longer stretch of "Until I leave it" is given as one already running, like the shorter ones (which start in the past).
    const window = inUse ? usedWindow(now, until, SHORTEST_WATCH_MINUTES) : topUpWindow(until);
    await DeviceActivity.startMonitoring(ASK_OPEN, { intervalStart: window.start, intervalEnd: window.end, repeats: true }, []);
    // Only uncovered once the phone holds the timer that covers it again.
    if (!DeviceActivity.getActivities().includes(ASK_OPEN)) {
      DeviceActivity.stopMonitoring(OPEN_TIMERS);
      return null;
    }
    save('askOpenUntil', until.getTime());
    save('askOpenInUse', inUse ? 1 : 0);
    save('askOpenedAt', Date.now());
    if (justTapped) DeviceActivity.unblockSelection({ activitySelectionId: TAPPED_ID }, 'plainlimit-ask-tapped');
    else DeviceActivity.unblockSelection(SELECTION, 'plainlimit-ask');
    // Used once: a later sum with no new tap opens the whole list, and counts as the list's.
    DeviceActivity.userDefaultsRemove(TAPPED_AT);
    return { until, inUse, justTapped };
  } catch {
    try {
      // Nothing is left running for a list that stayed covered.
      DeviceActivity.stopMonitoring(OPEN_TIMERS);
    } catch {
      // Nothing more to do.
    }
    return null;
  }
}

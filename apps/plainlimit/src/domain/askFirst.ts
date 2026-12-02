/**
 * "Second thought" (called Ask first in the code): a second, optional list of apps that ask for one sum every time
 * they are opened, whatever the battery says. Opening takes a moment of
 * thought instead of a reflex (the first thing many people do on picking up
 * the phone is open Instagram or TikTok without deciding to).
 *
 * How it sits beside the battery:
 * - The list is its own picks (`ASK_ID`), covered with its own screen. The
 *   phone shows that screen for an app on this list, and the battery's screens
 *   for every other covered app (the library picks a screen by the list an app
 *   is on, among lists named in a running activity: hence `ASK_WATCH`).
 * - One sum opens the whole list for `openMinutes`, then it is covered again.
 *   iOS never tells an app when another app is closed, so "every open" is
 *   really "every few minutes of use".
 * - Or, with "Until I leave it" (`whileInUse`), one sum keeps the list open for
 *   as long as it is being used, and it is covered again `IDLE_MINUTES` after
 *   the last minute of use. The owner, 2026-11-22: some people want to stay
 *   in an app as long as they like, but it must not then be open all day;
 *   ideally it asks again every time the phone is picked up. iOS never tells
 *   an app that the phone was locked or picked up, so this is the nearest
 *   thing: a timer that every minute of use puts off (see `ASK_IDLE`).
 * - An app on both lists still counts towards the battery. While the battery
 *   is empty (and no time has been earned), the battery's lock wins, and so
 *   does its screen (`coverWins`): the app shows "Battery's empty" with the
 *   way to earn time, not this list's sum, which could not open it. The sum
 *   opens only what the battery leaves alone.
 */

/** The saved picks for this list. Also part of `ASK_WATCH`'s name, which is what lets the phone show this list's screen. */
export const ASK_ID = 'plask';
/** Runs all day while the list is on: nothing happens at its checkpoints; it is only there so the phone shows this list's screen. */
export const ASK_WATCH = 'plask';
/** The timer while the list is open; when it ends the list is covered again. */
export const ASK_OPEN = 'plaskopen';
/**
 * "Until I leave it": the timer whose START is the moment the list is covered
 * again. Every minute of use (`ASK_USE`) stops it and starts it afresh, so it
 * only ever starts once the list has gone unused for `IDLE_MINUTES`. It is the
 * start that covers, never the end: the phone reports an end for a timer that
 * is stopped while it runs, and one that has not started yet can be put off
 * without anything being reported.
 */
export const ASK_IDLE = 'plaskidle';
/** "Until I leave it": counts the minutes the list is used after a sum. Each one puts `ASK_IDLE` off. */
export const ASK_USE = 'plaskuse';

export const OPEN_CHOICES = [5, 10, 15] as const;
export type OpenMinutes = (typeof OPEN_CHOICES)[number];
/** How long one sum opens the list for: a number of minutes, or 'use' for "Until I leave it". */
export type OpenChoice = OpenMinutes | 'use';

/** "Until I leave it": the list is covered again this long after its last minute of use. */
export const IDLE_MINUTES = 2;
/** "Until I leave it": the longest one sum keeps the list open, however much it is used. Then it asks once more. */
export const USE_CAP_MINUTES = 60;
/** "Until I leave it": how long an `ASK_IDLE` timer runs once it has started (see `idleWindow`). */
export const IDLE_SPAN_MINUTES = 23 * 60;

export interface AskFirst {
  on: boolean;
  /** The minutes one sum opens the list for. Kept as the last number chosen while `whileInUse` is on. */
  openMinutes: OpenMinutes;
  /** "Until I leave it": open for as long as the list is being used, instead of for `openMinutes`. */
  whileInUse?: boolean;
  /**
   * The sum opens the whole list, as before 1.1's polish. Missing: it opens
   * only the app whose lock screen was tapped (the owner, 2026-11-23: "it
   * would be nice if only the app that they want to unlock unlocked"), or the
   * whole list where the phone noted no tap (src/platform/askFirst.ts).
   */
  wholeList?: boolean;
  /**
   * Growing sums: each open since the recharge asks for one more sum than the
   * last (1, 2, 3...), with no cap, starting over at the recharge. Off unless
   * chosen (the owner, 2026-12-01: "maybe that's not the main option ... like
   * hard mode").
   */
  growing?: boolean;
  /** Opens a day: after this many opens since the recharge, no more until the next one. Missing: no limit. */
  opensADay?: OpensADay;
  /** Rest after use: once the apps are covered again, they stay shut this many minutes. Missing: none. */
  restMinutes?: RestMinutes;
  /**
   * Make it harder's choices that make it easier, waiting for the next
   * recharge (the owner, 2026-12-01: "Make sure the make it harder is not
   * into effect until next day ... if they try making it easier, first day is
   * still free"). Harder choices start at once. The fields above are what is
   * in effect now.
   */
  easier?: Partial<Harder>;
  /**
   * Switched off, but on until the next recharge (the owner, 2026-12-01:
   * "switching should not be able to turn off until next day, ofcourse with
   * emergency pass they can"). `on` stays true until then.
   */
  offAtRecharge?: true;
}

/** Make it harder's three choices, as values: off is false, 0 (no limit) and 0 (no rest). */
export interface Harder {
  growing: boolean;
  opensADay: OpensADay;
  restMinutes: RestMinutes;
}

/** The limits on opens a day to choose from: no limit (0), or this many. */
export const OPENS_CHOICES = [0, 3, 5, 10] as const;
export type OpensADay = (typeof OPENS_CHOICES)[number];
/** The rests after use to choose from, in minutes: none (0), or this long. */
export const REST_CHOICES = [0, 15, 30, 60] as const;
export type RestMinutes = (typeof REST_CHOICES)[number];

/** How many times the app keyed `key` opened since the recharge (`DayState.askOpensBy`). */
export function opensOf(day: { askOpensBy?: Record<string, number> }, key: string): number {
  return day.askOpensBy?.[key] ?? 0;
}

/** The day's counts with one more open of the app keyed `key`. */
export function withOpen<D extends { askOpens?: number; askOpensBy?: Record<string, number> }>(day: D, key: string): D {
  return { ...day, askOpens: (day.askOpens ?? 0) + 1, askOpensBy: { ...day.askOpensBy, [key]: opensOf(day, key) + 1 } };
}

/** How many sums the next open asks for, given how many opens there were since the recharge. */
export function sumsForOpen(ask: Pick<AskFirst, 'growing'>, opensSoFar: number): number {
  return ask.growing === true ? Math.max(0, Math.floor(opensSoFar)) + 1 : 1;
}

/** When a rest after use ends, for apps covered again at `closedAtMs` (0 when there is no rest, or nothing has closed). */
export function restEnds(closedAtMs: number, restMinutes: number): number {
  return closedAtMs > 0 && restMinutes > 0 ? closedAtMs + restMinutes * 60_000 : 0;
}

/** Whether the sum can be offered now: yes with so many sums, or not, because the day's opens are used up or the apps are resting. */
export type AskGate = { kind: 'ok'; sums: number } | { kind: 'limit'; opens: number } | { kind: 'rest'; until: number };

/**
 * The gate in front of the sum. The day's limit comes first: a rest that
 * ends before the recharge would only lead to "none left". An emergency pass
 * goes round all of it (store.ts, `usePass`).
 */
export function askGate(ask: AskFirst, opens: { app: number; all: number }, restUntilMs: number, nowMs: number): AskGate {
  // The day's limit is for all the apps together, and growing sums go app by app (the owner, 2026-12-01: "Across total apps").
  const limit = ask.opensADay ?? 0;
  if (limit > 0 && opens.all >= limit) return { kind: 'limit', opens: limit };
  if (restUntilMs > nowMs) return { kind: 'rest', until: restUntilMs };
  return { kind: 'ok', sums: sumsForOpen(ask, opens.app) };
}

/** Make it harder as it is in effect now. */
export function harderOf(ask: AskFirst): Harder {
  return { growing: ask.growing === true, opensADay: ask.opensADay ?? 0, restMinutes: ask.restMinutes ?? 0 };
}

/** Make it harder as the person has chosen it: easier choices waiting for the recharge over what is in effect. */
export function chosenHarder(ask: AskFirst): Harder {
  return { ...harderOf(ask), ...ask.easier };
}

/** Whether `to` makes that choice easier than `from`: growing sums off, more opens a day (none is the most), a shorter rest. */
export function easierThan<K extends keyof Harder>(key: K, to: Harder[K], from: Harder[K]): boolean {
  if (key === 'growing') return from === true && to === false;
  if (key === 'opensADay') return ((to as number) || Infinity) > ((from as number) || Infinity);
  return (to as number) < (from as number);
}

/**
 * Make it harder changed. A harder choice starts at once; an easier one waits
 * for the next recharge, unless `free` (the day setup finished in, or while
 * an emergency pass runs, as for the goal and the essentials). Choosing what
 * is in effect again takes back a change that was waiting.
 */
export function withHarder(ask: AskFirst, change: Partial<Harder>, free: boolean): AskFirst {
  const now = harderOf(ask);
  const waiting: Partial<Harder> = { ...ask.easier };
  for (const key of Object.keys(change) as (keyof Harder)[]) {
    const to = change[key];
    if (to === undefined) continue;
    if (!free && easierThan(key, to, now[key])) (waiting as Record<string, unknown>)[key] = to;
    else {
      (now as unknown as Record<string, unknown>)[key] = to;
      delete waiting[key];
    }
  }
  const { growing: _g, opensADay: _o, restMinutes: _r, easier: _e, ...rest } = ask;
  return {
    ...rest,
    ...(now.growing ? { growing: true } : {}),
    ...(now.opensADay ? { opensADay: now.opensADay } : {}),
    ...(now.restMinutes ? { restMinutes: now.restMinutes } : {}),
    ...(Object.keys(waiting).length > 0 ? { easier: waiting } : {}),
  };
}

/** What a recharge (or an emergency pass) does to Make it harder: easier choices waiting for it start. */
export function harderAtRecharge(ask: AskFirst): AskFirst {
  return ask.easier ? withHarder(ask, ask.easier, true) : ask;
}

/** Whether the person has it switched on: on, and not switched off for the recharge. */
export function askChosenOn(ask: AskFirst): boolean {
  return ask.on && ask.offAtRecharge !== true;
}

/**
 * The switch. On starts at once (and takes back an off that was waiting).
 * Off waits for the next recharge, unless `free` (the day setup finished in,
 * or while an emergency pass runs: changes.ts).
 */
export function askSwitch(ask: AskFirst, on: boolean, free: boolean): AskFirst {
  const { offAtRecharge: _w, ...rest } = ask;
  if (on || free || !ask.on) return { ...rest, on };
  return { ...rest, offAtRecharge: true };
}

/** What a recharge (or an emergency pass) does to Second thought: what was waiting for it starts. */
export function askAtRecharge(ask: AskFirst): AskFirst {
  const eased = harderAtRecharge(ask);
  if (!eased.offAtRecharge) return eased;
  const { offAtRecharge: _w, ...rest } = eased;
  return { ...rest, on: false };
}

/** Whether anything is waiting for the recharge. */
export function askWaiting(ask: AskFirst | undefined): boolean {
  return !!ask && (ask.easier !== undefined || ask.offAtRecharge === true);
}

/** "Make it harder" in a few words, for its row: "Off", or what is on, as chosen. */
export function harderShort(ask: AskFirst): string {
  const h = chosenHarder(ask);
  const parts = [h.growing ? 'Growing sums' : '', h.opensADay ? `${h.opensADay} a day` : '', h.restMinutes ? `${restWords(h.restMinutes)} rest` : ''].filter(Boolean);
  if (parts.length === 0) return 'Off';
  const line = parts.join(', ');
  return line.charAt(0).toUpperCase() + line.slice(1);
}

/** "30 min", "1 hour". */
export function restWords(minutes: number): string {
  return minutes === 60 ? '1 hour' : `${minutes} min`;
}

/**
 * Off, and "Until I leave it" once it is turned on (the owner, 2026-11-22: it
 * is the choice they use, and wanted it to be the one a new person starts
 * with). The minutes are what it falls back to if the phone refuses the timers
 * that choice needs, and what a number is chosen from.
 */
export const DEFAULT_ASK_FIRST: AskFirst = { on: false, openMinutes: 10, whileInUse: true };

/** After Apple's list closes with `picked` apps in it: picking apps turns the list on, and an empty list turns it off. */
export function onAfterPicking(picked: number): boolean {
  return picked > 0;
}

/**
 * What the switch on the Second thought screen shows: on only with something
 * picked, as nothing asks first otherwise. Where nothing can be picked (the
 * web preview) it shows the setting as saved.
 */
export function askShownOn(ask: AskFirst, picked: number, canPick: boolean): boolean {
  return ask.on && (picked > 0 || !canPick);
}

/**
 * The line under On or Off on the Second thought screen: what that means just
 * now. Off with nothing picked says how to turn it on, as the switch then
 * opens Apple's list.
 */
export function askStateLine(on: boolean, picked: number, canPick: boolean): string {
  if (!on) return canPick && picked === 0 ? 'Pick apps and it turns on' : 'Apps open as usual';
  if (!canPick) return 'Your apps ask first';
  return picked === 1 ? '1 app asks first' : `${picked} apps ask first`;
}

/**
 * A saved copy read back, with anything missing or odd put right. Nothing
 * saved reads as the default. A saved copy keeps what it said: one without
 * `whileInUse` chose minutes (or was saved before "Until I leave it" was the
 * default), and stays on its minutes.
 */
export function repairAskFirst(raw: unknown): AskFirst {
  if (!raw || typeof raw !== 'object') return { ...DEFAULT_ASK_FIRST };
  const r = raw as Record<string, unknown>;
  const openMinutes = (OPEN_CHOICES as readonly number[]).includes(r.openMinutes as number) ? (r.openMinutes as OpenMinutes) : DEFAULT_ASK_FIRST.openMinutes;
  const ask: AskFirst = r.whileInUse === true ? { on: r.on === true, openMinutes, whileInUse: true } : { on: r.on === true, openMinutes };
  // The polish of 1.1 (2026-12-01): each is written down only when it differs from the default.
  if (r.wholeList === true) ask.wholeList = true;
  if (r.growing === true) ask.growing = true;
  if ((OPENS_CHOICES as readonly number[]).includes(r.opensADay as number) && r.opensADay !== 0) ask.opensADay = r.opensADay as OpensADay;
  if ((REST_CHOICES as readonly number[]).includes(r.restMinutes as number) && r.restMinutes !== 0) ask.restMinutes = r.restMinutes as RestMinutes;
  // Easier choices waiting for the recharge: only real choices, and only while they are easier than what is in effect.
  if (r.easier && typeof r.easier === 'object') {
    const e = r.easier as Record<string, unknown>;
    const now = harderOf(ask);
    const easier: Partial<Harder> = {};
    if (typeof e.growing === 'boolean' && easierThan('growing', e.growing, now.growing)) easier.growing = e.growing;
    if ((OPENS_CHOICES as readonly number[]).includes(e.opensADay as number) && easierThan('opensADay', e.opensADay as OpensADay, now.opensADay)) easier.opensADay = e.opensADay as OpensADay;
    if ((REST_CHOICES as readonly number[]).includes(e.restMinutes as number) && easierThan('restMinutes', e.restMinutes as RestMinutes, now.restMinutes)) easier.restMinutes = e.restMinutes as RestMinutes;
    if (Object.keys(easier).length > 0) ask.easier = easier;
  }
  if (r.offAtRecharge === true && ask.on) ask.offAtRecharge = true;
  return ask;
}

/** Which choice is made on the Second thought screen. */
export function openChoice(ask: AskFirst): OpenChoice {
  return ask.whileInUse === true ? 'use' : ask.openMinutes;
}

/** What choosing `choice` changes. "Until I leave it" keeps the minutes as they were, for when a number is chosen again. */
export function openChange(choice: OpenChoice): Partial<AskFirst> {
  return choice === 'use' ? { whileInUse: true } : { openMinutes: choice, whileInUse: false };
}

/** The longest one sum opens the list for, in minutes: the number chosen, or the cap of "Until I leave it". */
export function openSpan(ask: AskFirst): number {
  return ask.whileInUse === true ? USE_CAP_MINUTES : ask.openMinutes;
}

/** The choice in a few words, for its tile in Settings: "10 min", or "until I leave it". */
export function openShort(ask: AskFirst): string {
  return ask.whileInUse === true ? 'until I leave it' : `${ask.openMinutes} min`;
}

/**
 * When an open stretch that starts at `now` ends: `openMinutes` later, on the
 * minute (the phone's timers go by whole minutes), never sooner than one whole
 * minute away, and never past a minute before the recharge, when the day's
 * covers are put back anyway.
 */
export function openUntil(now: Date, openMinutes: number, nextRechargeMs: number): Date {
  const minute = 60_000;
  const end = Math.ceil((now.getTime() + openMinutes * minute) / minute) * minute;
  return new Date(Math.max(Math.ceil((now.getTime() + minute) / minute) * minute, Math.min(end, nextRechargeMs - minute)));
}

/** A time of day, as the phone's timers take it. */
export interface AskClock {
  hour: number;
  minute: number;
}

function clockAt(ms: number): AskClock {
  const at = new Date(ms);
  return { hour: at.getHours(), minute: at.getMinutes() };
}

/**
 * "Until I leave it": the stretch the phone counts the list's use over, after a
 * sum at `now` that opens it until `until` at the latest. It has already
 * begun (a minute ago, or sooner where the phone's shortest stretch needs
 * it), so use counts from the sum on, and it ends with the open stretch.
 */
export function usedWindow(now: Date, until: Date, shortestMinutes: number): { start: AskClock; end: AskClock } {
  const minute = 60_000;
  const start = Math.min(now.getTime() - minute, until.getTime() - (shortestMinutes + 1) * minute);
  return { start: clockAt(start), end: clockAt(until.getTime()) };
}

/**
 * "Until I leave it": the first timer after a sum at `now`. It starts
 * `IDLE_MINUTES` later, on the minute (the phone's timers go by whole
 * minutes), and runs for most of a day: the phone reports a start the first
 * time it is used during the stretch, so the stretch has to still be running
 * whenever the phone is next picked up.
 */
export function idleWindow(now: Date): { start: AskClock; end: AskClock } {
  const minute = 60_000;
  const start = Math.ceil((now.getTime() + IDLE_MINUTES * minute) / minute) * minute;
  return { start: clockAt(start), end: clockAt(start + IDLE_SPAN_MINUTES * minute) };
}

/** "Until I leave it": the name of the checkpoint at `minutes` of use. */
export function tickOfUse(minutes: number): string {
  return `use${String(minutes).padStart(2, '0')}`;
}

/**
 * Whose screen a covered app or website shows while the battery's cover is up
 * over everything but the essentials (empty, the last warning, or the morning
 * check-in): the cover's (true), or its own list's.
 *
 * The owner, 2026-12-02, on an app on this list with the battery empty: "it
 * prompts me for the second thought screen, and then my battery's out, so it
 * should probably prompt me for the other one". Until then the phone showed a
 * list's own screen for any app on it, so that app offered one sum, the sum
 * opened nothing (the battery's lock stayed), and the way to earn time was
 * never offered.
 *
 * The phone follows this rule itself (the library patch, plainlimitCoverWins),
 * for the screen and for what its buttons do, so the two always agree:
 * - an app that is not an essential is behind the cover: the cover's screen;
 * - an essential is never behind it: its list's, if anything covers it;
 * - a website: its list's, as the cover leaves websites alone (a browser that
 *   is not an essential is covered as an app).
 */
export function coverWins(coveringAll: boolean, what: 'app' | 'site', essential: boolean): boolean {
  return coveringAll && what === 'app' && !essential;
}

/** Whether a sum also opens the apps that count towards the battery: not while it is empty with no earned time running. */
export function opensCountedApps(batteryEmpty: boolean, earnedTimeRunning: boolean): boolean {
  return !batteryEmpty || earnedTimeRunning;
}

/**
 * The words on the covering screen for an app on the list.
 * `{applicationOrDomainDisplayName}` is filled in by the phone. As on the
 * battery's screens, the main button is the safe one (close) and the second
 * is the way through.
 *
 * While the battery's cover is up, an app behind it shows the battery's
 * screen instead (`coverWins`), so this one is then only seen on what the
 * battery leaves alone: a website in a browser kept open. The usual words
 * still say that the sum needs charge, and `batteryEmpty` (written when
 * Plainlimit sees the battery empty) says that apps that count stay locked.
 */
export function askShieldCopy(open: number | 'use', rechargeLabel: string, batteryEmpty = false, growing = false): { title: string; line: string; primary: string; secondary: string } {
  // Growing sums: the lock screen can't know how many the next open asks for (it is written ahead), so it says how it grows.
  const secondary = growing ? 'Solve the sums' : 'Solve one sum';
  if (batteryEmpty) {
    return {
      title: "Battery's empty",
      line: `Apps that count stay locked until ${rechargeLabel}. ${growing ? 'The sums still open' : 'One sum still opens'} the Second thought apps that don't count.`,
      primary: 'Close this app',
      secondary,
    };
  }
  const first = growing ? 'Each open today asks for one more sum' : 'One sum';
  return {
    title: 'Second thought',
    line:
      open === 'use'
        ? `${first}, then {applicationOrDomainDisplayName} stays open until you leave it, while your battery has charge.`
        : `${first}, then {applicationOrDomainDisplayName} opens for ${open} minutes, while your battery has charge.`,
    primary: 'Not now',
    secondary,
  };
}

/** The notification the covering screen's button sends; tapping it opens the sum. */
export function askNotice(): { title: string; body: string; route: '/ask' } {
  return { title: 'Second thought', body: 'Tap to solve one sum and open it.', route: '/ask' };
}

/**
 * The line under the sum, saying what solving it does. `justTapped`: only
 * the app whose lock screen was tapped opens (src/platform/askFirst.ts).
 */
export function askLead(open: number | 'use', opensCounted: boolean, rechargeLabel: string, justTapped = false): string {
  const who = justTapped ? 'The app you tapped' : 'Your Second thought apps';
  const what = open === 'use' ? `${who} ${justTapped ? 'stays' : 'stay'} open until you leave ${justTapped ? 'it' : 'them'}, then ${justTapped ? 'asks' : 'ask'} again.` : `${who} ${justTapped ? 'opens' : 'open'} for ${open} minutes, then ${justTapped ? 'asks' : 'ask'} again.`;
  return opensCounted ? what : `${what} Apps that also count stay locked until ${rechargeLabel}, as the battery is empty.`;
}

/** What the sum's screen says once it is open: a heading, and the line under it. `justTapped`: only the app tapped was opened. */
export function askOpened(open: number | 'use', untilLabel: string, justTapped = false): { title: string; line: string } {
  if (justTapped) {
    if (open === 'use') return { title: 'Open until you leave it', line: `The app you tapped stays open until you leave it, and asks again about ${IDLE_MINUTES} minutes after you leave. Go back to it.` };
    return { title: `Open for ${open} minutes`, line: `The app you tapped is open until ${untilLabel}. Go back to it.` };
  }
  if (open === 'use') {
    return {
      title: 'Open until you leave it',
      line: `Your Second thought apps stay open until you leave them, and ask again about ${IDLE_MINUTES} minutes after you leave. Go back to the one you wanted.`,
    };
  }
  return { title: `Open for ${open} minutes`, line: `Your Second thought apps are open until ${untilLabel}. Go back to the one you wanted.` };
}

/** The heading over the sums: "One sum to open", "3 sums to open". */
export function askTitle(sums: number): string {
  return sums === 1 ? 'One sum to open' : `${sums} sums to open`;
}

/** What the sum's screen says when it can't be offered (`askGate`): a heading and a line. */
export function askShut(gate: Exclude<AskGate, { kind: 'ok' }>, rechargeLabel: string, restLabel: string): { title: string; line: string } {
  // The limit is for all the apps together (the owner on build 191: "Across total apps").
  if (gate.kind === 'limit') return { title: 'No opens left today', line: `Your Second thought apps have had their ${gate.opens} opens for today. They open again after ${rechargeLabel}.` };
  return { title: 'Resting', line: `Your Second thought apps take a rest after use. They can open again at ${restLabel}.` };
}

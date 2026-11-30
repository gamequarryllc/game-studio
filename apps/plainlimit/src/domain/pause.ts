// A pause, a way to unlock (ways.ts; Pro): nothing to do but wait, and the
// wait grows. It runs by the clock, so the phone can be put down or locked
// while it does; the time is given when the screen is looked at again after
// the pause is over. Proposed to the owner on 2026-11-30.

/**
 * How many minutes the next unlock makes you wait, given how many were
 * already earned since the recharge: 1, then 2, then 3, one more each time,
 * until the recharge starts it again. How many minutes that gives is the same
 * whatever the way (`unlockMinutes` in ways.ts).
 */
export function pauseMinutesFor(alreadyEarned: number): number {
  return 1 + Math.max(0, Math.floor(alreadyEarned));
}

/** What is left of a pause that began at `startedAt` (ms), in whole seconds, never below zero. */
export function pauseLeft(minutes: number, startedAt: number, now: number): number {
  return Math.max(0, Math.ceil((startedAt + minutes * 60_000 - now) / 1000));
}

/** "1:05": what is left, as the screen shows it. */
export function pauseClock(seconds: number): string {
  const s = Math.max(0, Math.floor(seconds));
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;
}

/** The same for a screen reader: "1 minute 5 seconds". */
export function pauseSpoken(seconds: number): string {
  const s = Math.max(0, Math.floor(seconds));
  const m = Math.floor(s / 60);
  const parts = [m > 0 ? `${m} ${m === 1 ? 'minute' : 'minutes'}` : '', s % 60 > 0 || m === 0 ? `${s % 60} ${s % 60 === 1 ? 'second' : 'seconds'}` : ''];
  return parts.filter(Boolean).join(' ');
}

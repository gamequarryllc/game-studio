// Opens the morning check-in (src/app/morning.tsx) once, from wherever asks.
//
// Two things open it: Today, by itself while the morning waits, and the lock
// screen's notification. Opened from the notification with the app closed,
// both asked at once, and the check-in came up twice: after "Open my apps"
// and Done, a second one said "Morning done" and needed Done again (the
// owner's recording of build 191, 2026-12-01). Now a second ask while one is
// open, or just asked for, does nothing.

/** How long after one is asked for that another ask is taken for the same one: the screen takes a moment to come up. */
export const MORNING_ASK_MS = 3000;

let open = 0;
let askedAt = -Infinity;

/** Opens the check-in unless one is open or was just asked for. Whether it was opened. */
export function openMorning(push: (route: '/morning') => void, now = Date.now()): boolean {
  if (open > 0 || now - askedAt < MORNING_ASK_MS) return false;
  askedAt = now;
  push('/morning');
  return true;
}

/** Called by the check-in as it comes up; what it returns, as it goes. */
export function morningShown(): () => void {
  open += 1;
  return () => {
    open = Math.max(0, open - 1);
  };
}

import { askAtRecharge, askWaiting } from './askFirst';
import { morningAtRecharge } from './morning';
import type { Settings } from './types';

// Switches and limits whose loosening waits for the next recharge, besides the
// goal (goal.ts), the recharge time (recharge.ts) and the essentials (the
// phone's: essentials.ts): Second thought off and Make it harder made easier
// (askFirst.ts), and the morning check-in off (morning.ts). What starts at a
// recharge starts at an emergency pass too (changes.ts).

/** The settings with what was waiting for the recharge started. */
export function waitingAtRecharge(settings: Settings): Settings {
  const ask = settings.askFirst && askWaiting(settings.askFirst) ? { askFirst: askAtRecharge(settings.askFirst) } : {};
  const morning = settings.morning?.offAtRecharge ? { morning: morningAtRecharge(settings.morning) } : {};
  return { ...settings, ...ask, ...morning };
}

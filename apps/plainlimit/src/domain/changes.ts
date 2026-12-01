import { goalFree, withGoal } from './goal';
import { passActive } from './record';
import type { Doc } from './types';
import { waitingAtRecharge } from './waiting';

// One rule for every setting that would loosen the day: the goal, the
// essentials, the recharge time, Second thought off, Make it harder made
// easier and the morning check-in off. Making things stricter starts at once;
// loosening waits for the next recharge, so it can't be used as a way round
// a lock that is up.
//
// Except on the day setup finished in, to get a feel for it, and while an
// emergency pass runs. The owner, 2026-12-01: "the emergency is a switch to
// allow pretty much any setting to be changed". So every one of those
// settings asks this one question, and using a pass also starts whatever was
// already waiting (`startWaiting`).

/** Whether any change starts at once now. */
export function changesFree(doc: Doc, now: Date): boolean {
  return goalFree(doc) || passActive(doc.record, now);
}

/**
 * What using an emergency pass does to the settings: everything waiting for
 * the recharge starts now. The goal as if raised during the pass (goal.ts,
 * `withGoal`); the rest as at a recharge (waiting.ts). A recharge time and
 * essentials waiting are started by the store, which tells the phone.
 */
export function startWaiting(doc: Doc): Doc {
  const raised = doc.settings.nextGoalMinutes !== undefined ? withGoal(doc, doc.settings.nextGoalMinutes, true) : doc;
  return { ...raised, settings: waitingAtRecharge(raised.settings) };
}

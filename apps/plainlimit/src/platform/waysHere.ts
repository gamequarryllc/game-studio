import { waysOffered, type WayId } from '@/domain/ways';

import { DEV_TOOLS } from './screenTime';
import { TAG_AVAILABLE } from './tag';

/**
 * The ways to unlock offered in this copy of the app on this phone, in order:
 * every way in a test build, and in the App Store copy only the ones passed
 * on a phone (ways.ts, `launched`). A tag is left out where nothing can read
 * one: an iPad (App Review used one on 2026-11-26). A screen reads this once,
 * outside its component: it does not change while the app runs.
 */
export function waysHere(): readonly WayId[] {
  return waysOffered(DEV_TOOLS === true, { nfc: TAG_AVAILABLE === true });
}

import { waysOffered, type WayId } from '@/domain/ways';

import { DEV_TOOLS } from './screenTime';

/**
 * The ways to unlock offered in this copy of the app, in order: every way in
 * a test build, and in the App Store copy only the ones passed on a phone
 * (ways.ts, `launched`). A screen reads it once, outside its component: it
 * does not change while the app runs.
 */
export function waysHere(): readonly WayId[] {
  return waysOffered(DEV_TOOLS === true);
}

import type { EarnStep } from '@/domain/ways';

/**
 * What the unlock screen (src/app/puzzle.tsx) hands to a way's own screen.
 * The screen around it grants the time, shows what was earned and offers the
 * way out, so a way only draws its heading (`WayHeader`, with its own line
 * under it) and its work, and says when the work is done.
 */
export interface WayScreenProps {
  /** This unlock: how much it asks for and what it gives. Fixed when the screen opened. */
  step: EarnStep;
  /** The heading: "Earn 15 minutes", or the way's own when it is being tried from Settings. */
  title: string;
  /** Tried from Settings: nothing is earned, and nothing is said about the battery. */
  practice: boolean;
  /** The line under the heading, where the screen around it has its own (the morning check-in). Missing: the way's own. */
  lead?: string;
  /** The work is done. Called once; the time is granted by the screen around it. */
  onDone: () => void;
  /**
   * Do this unlock with sums instead: for a way that can't be done right now
   * (the camera is off, a dark room). Missing when there is no such way out:
   * a try from Settings, and the sums themselves.
   */
  onUseDefault?: () => void;
}

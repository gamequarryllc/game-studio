import type { EarnStep } from '@/domain/ways';

/**
 * What the unlock screen (src/app/puzzle.tsx) hands to a way's own screen.
 * The screen around it says what is being earned, grants the time and offers
 * the way out, so a way only draws its own work and says when it is done.
 */
export interface WayScreenProps {
  /** This unlock: how much it asks for and what it gives. Fixed when the screen opened. */
  step: EarnStep;
  /** The work is done. Called once; the time is granted by the screen around it. */
  onDone: () => void;
}

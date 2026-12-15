import type { IntentLevel } from '@/domain/types';

// What other people have said about a destination-week. The shared backend
// (Firebase: anonymous sign-in, App Check, Firestore and two small functions;
// NOTES.md, "Community backend") is not connected yet, so for now this
// answers with nothing and the app shows only the person's own intent and pin.
// When it is connected, this file is the only one that changes.

export interface Summary {
  counts: Record<IntentLevel, number>;
  /** Pins per geohash-6 cell, already cut to cells with at least MIN_PINS. */
  cells: Record<string, number>;
  medianNights?: number;
}

export const CONNECTED = false;

export async function fetchSummary(_destinationId: string, _weekStart: string): Promise<Summary | null> {
  return null;
}

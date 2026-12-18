// The shapes the app works with. The curated data lives in src/data/*.json and
// is checked against these by src/domain/__tests__/dataset.test.ts.

/** The kind of scene on a place's cover. */
export type Setting = 'beach' | 'city' | 'desert' | 'lake' | 'forest';

export type Vibe = 'college' | 'festival' | 'nightlife' | 'sports' | 'mixed' | 'family';

/** "confirmed": dated by an organiser or official source. "usual": the pattern from past years. */
export type Certainty = 'confirmed' | 'usual';

export interface Area {
  name: string;
  lat: number;
  lng: number;
  /** Metres. */
  radius: number;
}

export interface Destination {
  id: string;
  name: string;
  /** A shorter name for the map label, when the full one is long. */
  short?: string;
  state: string;
  lat: number;
  lng: number;
  zoom: number;
  setting: Setting;
  /** Editorial "popular areas", shown on the stay map until enough people drop pins. */
  areas: Area[];
}

export interface Period {
  id: string;
  destinationId: string;
  name: string;
  /** ISO dates, inclusive. */
  start: string;
  end: string;
  certainty: Certainty;
  kind: 'event' | 'season' | 'holiday';
  vibes: Vibe[];
  /** 1 (some buzz) to 5 (packed). */
  intensity: number;
  why: string;
  sourceIds: string[];
}

export interface Source {
  id: string;
  title: string;
  publisher: string;
  url: string;
  retrieved: string;
}

export type IntentLevel = 'interested' | 'planning' | 'going';

/** "Where I'd stay" is one fixed circle, about half a mile across town: nothing to choose, and nobody can cover the map. */
export const AREA_RADIUS = 800;

export interface Intent {
  level: IntentLevel;
  /** Geohash of the middle of your area (7 characters, about 150 m); shared only as its 6-character parent. */
  cell?: string;
  updatedAt: number;
}

/** What the phone keeps. */
export interface Doc {
  version: 1;
  /** Confirmed 18 or older on first run. */
  adult: boolean;
  saved: string[];
  /** Keyed by intentKey(destinationId, weekStart). */
  intents: Record<string, Intent>;
  /** Trip reminders are on unless this is set. */
  remindersOff?: boolean;
  /** Show a made-up crowd so the app can be seen as if launched. */
  sample?: boolean;
}

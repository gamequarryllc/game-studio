// The shapes the app works with. Every source (Ticketmaster, a calendar link,
// the studio's nightly city feed, the sample town) is turned into Event.

export type Category =
  | 'dance'
  | 'nightlife'
  | 'music'
  | 'stage'
  | 'volunteer'
  | 'social'
  | 'outdoors'
  | 'food'
  | 'arts'
  | 'family'
  | 'sports';

export type SourceKind = 'ticketmaster' | 'calendar' | 'wordpress' | 'city' | 'sample';

export interface Event {
  /** Stable across refreshes: the source's kind plus its own id. */
  id: string;
  title: string;
  category: Category;
  /** Start and end as milliseconds since 1970 (UTC). end may be missing. */
  start: number;
  end?: number;
  allDay?: boolean;
  venue: string;
  address: string;
  lat: number;
  lng: number;
  description?: string;
  /** "Free", "$15", "$20 to $45". Empty when unknown. */
  price?: string;
  /** The listing on the source's own site. */
  url?: string;
  source: SourceKind;
  /** A person-readable name for where it came from: "Ticketmaster", a calendar's name. */
  sourceName: string;
}

/** A calendar link the person added: an .ics address, a webcal link, a public Google Calendar, or a WordPress events site. */
export interface Feed {
  id: string;
  url: string;
  name: string;
  kind: 'calendar' | 'wordpress';
  addedAt: number;
  /** When it last loaded, and how many events it gave; or what went wrong. */
  lastOkAt?: number;
  lastCount?: number;
  lastError?: string;
}

export type NavApp = 'ask' | 'apple' | 'google' | 'waze';

export interface Settings {
  onboarded: boolean;
  /** The person's own free Ticketmaster key. Kept on this phone only. */
  ticketmasterKey: string;
  useTicketmaster: boolean;
  useCityFeeds: boolean;
  navApp: NavApp;
  /** Developer: show the sample town's events. */
  sample: boolean;
}

export interface Camera {
  lat: number;
  lng: number;
  zoom: number;
}

/** What part of the map is in view. */
export interface Region {
  lat: number;
  lng: number;
  latDelta: number;
  lngDelta: number;
}

export interface Doc {
  version: 1;
  settings: Settings;
  feeds: Feed[];
  /** Saved events, kept whole so they still open after the source drops them. */
  saved: Event[];
  /** Places from calendar LOCATION lines already looked up: text to point, or null when nothing was found. */
  geocache: Record<string, { lat: number; lng: number } | null>;
  lastCamera?: Camera;
}

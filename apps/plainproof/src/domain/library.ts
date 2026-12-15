import { DocError, cleanText, emptyDoc, filesInUse, parseDoc, photoIdsInUse } from './doc';
import { isSafeId, newId } from './ids';
import { SUGGESTED_ROOMS, addRooms, type RoomSeed } from './actions';
import { itemTotalCents } from './selectors';
import { LIMITS, type Doc, type Id } from './types';

// Everything the app keeps: one or more places, each with its own inventory.
// A place is a file cabinet (a home, a rental, an office, a storage unit); its
// document is exactly what the app kept when there was only ever one home, so
// every screen still works on one document at a time: the current place's.

export const LIBRARY_FORMAT = 'plainproof-library';
export const LIBRARY_VERSION = 2;

export const PLACE_KINDS = ['home', 'rental', 'office', 'storage', 'other'] as const;
export type PlaceKind = (typeof PLACE_KINDS)[number];

export const PLACE_KIND_LABELS: Record<PlaceKind, string> = {
  home: 'Home',
  rental: 'Rental property',
  office: 'Office or business',
  storage: 'Storage unit',
  other: 'Somewhere else',
};

/** The free version keeps one place. Pro removes the limit. */
export const FREE_PLACE_LIMIT = 1;
export const MAX_PLACES = 24;

export interface Place {
  id: Id;
  kind: PlaceKind;
  doc: Doc;
}

export interface Library {
  version: typeof LIBRARY_VERSION;
  currentId: Id;
  places: Place[];
}

/** A library with one place: how a fresh install starts, and what an older single-home document becomes. */
export function libraryOf(doc: Doc, kind: PlaceKind = 'home'): Library {
  const id = newId();
  return { version: LIBRARY_VERSION, currentId: id, places: [{ id, kind, doc }] };
}

export function currentPlace(lib: Library): Place {
  return lib.places.find((p) => p.id === lib.currentId) ?? lib.places[0];
}

export function currentDoc(lib: Library): Doc {
  return currentPlace(lib).doc;
}

/** True when something a backup holds changed (not just the record of when a backup or report was made). */
export function contentChanged(before: Doc, after: Doc): boolean {
  return (
    before.rooms !== after.rooms ||
    before.items !== after.items ||
    before.profile !== after.profile ||
    before.settings !== after.settings
  );
}

function touch(doc: Doc, now: number): Doc {
  return { ...doc, meta: { ...doc.meta, modifiedAt: now } };
}

/**
 * Records when each place last changed, so "backed up" can't claim to be
 * current after a deleted item, a renamed room or a new policy number. When
 * the set of places itself changes (one added, removed or retyped), every
 * place is marked, since one backup holds them all.
 */
export function stampChanges(before: Library, after: Library, now: number): Library {
  if (before === after) return after;
  const shape = (lib: Library) => lib.places.map((p) => `${p.id}:${p.kind}`).join(',');
  const all = shape(before) !== shape(after);
  const old = new Map(before.places.map((p) => [p.id, p.doc]));
  let changed = false;
  const places = after.places.map((p) => {
    const was = old.get(p.id);
    if (all || !was || contentChanged(was, p.doc)) {
      changed = true;
      return { ...p, doc: touch(p.doc, now) };
    }
    return p;
  });
  return changed ? { ...after, places } : after;
}

/** Puts a changed document back as the current place's. */
export function setCurrentDoc(lib: Library, doc: Doc): Library {
  const at = currentPlace(lib);
  if (at.doc === doc) return lib;
  return { ...lib, places: lib.places.map((p) => (p.id === at.id ? { ...p, doc } : p)) };
}

/** Applies one change to every place's document (the currency, the time of a backup). */
export function mapDocs(lib: Library, change: (doc: Doc) => Doc): Library {
  return { ...lib, places: lib.places.map((p) => ({ ...p, doc: change(p.doc) })) };
}

export function switchPlace(lib: Library, id: Id): Library {
  if (lib.currentId === id || !lib.places.some((p) => p.id === id)) return lib;
  return { ...lib, currentId: id };
}

/** What a place is called. A home nobody has named yet is "Household", as it always was. */
export function placeName(place: Place): string {
  return place.doc.profile.homeName || (place.kind === 'home' ? 'Household' : PLACE_KIND_LABELS[place.kind]);
}

/**
 * The rooms a new place offers to start with, by kind of place, and which of them
 * start picked. A home offers the same rooms as the first-run setup; every other kind
 * has a short list of its own. The person can add their own on top.
 */
export const PLACE_ROOM_CHOICES: Record<PlaceKind, { rooms: readonly RoomSeed[]; picked: readonly string[] }> = {
  home: {
    rooms: SUGGESTED_ROOMS,
    picked: ['Living room', 'Kitchen', 'Bedroom', 'Bathroom'],
  },
  rental: {
    rooms: [
      { name: 'Living room', icon: 'sofa' },
      { name: 'Kitchen', icon: 'kitchen' },
      { name: 'Bedroom', icon: 'bed' },
      { name: 'Bathroom', icon: 'bath' },
      { name: 'Second bedroom', icon: 'bed' },
      { name: 'Dining area', icon: 'dining' },
      { name: 'Laundry', icon: 'laundry' },
      { name: 'Owner’s closet', icon: 'storage' },
      { name: 'Garage', icon: 'garage' },
      { name: 'Patio and yard', icon: 'outdoor' },
    ],
    picked: ['Living room', 'Kitchen', 'Bedroom', 'Bathroom'],
  },
  office: {
    rooms: [
      { name: 'Office', icon: 'desk' },
      { name: 'Front desk', icon: 'hall' },
      { name: 'Storage room', icon: 'storage' },
      { name: 'Meeting room', icon: 'dining' },
      { name: 'Break room', icon: 'kitchen' },
      { name: 'Shop floor', icon: 'box' },
      { name: 'Workshop', icon: 'garage' },
      { name: 'Server closet', icon: 'storage' },
    ],
    picked: ['Office', 'Front desk', 'Storage room'],
  },
  storage: {
    rooms: [
      { name: 'Unit', icon: 'box' },
      { name: 'Second unit', icon: 'box' },
      { name: 'Shelves', icon: 'storage' },
      { name: 'Furniture', icon: 'sofa' },
      { name: 'Vehicle bay', icon: 'garage' },
    ],
    picked: ['Unit'],
  },
  other: {
    rooms: [
      { name: 'Main room', icon: 'box' },
      { name: 'Garage', icon: 'garage' },
      { name: 'Shed', icon: 'outdoor' },
      { name: 'Workshop', icon: 'garage' },
      { name: 'Boat or RV', icon: 'box' },
      { name: 'Outdoors', icon: 'outdoor' },
    ],
    picked: ['Main room'],
  },
};

/** The rooms a new place starts with when nobody picks: the ones its kind starts picked. */
export function starterRooms(kind: PlaceKind): RoomSeed[] {
  const { rooms, picked } = PLACE_ROOM_CHOICES[kind];
  return rooms.filter((r) => picked.includes(r.name));
}

/** Adds a place and makes it the current one. It takes the currency and the owner's name from the place before it. */
/** `rooms` are the rooms it starts with; without them it gets the ones its kind starts picked, so its drawer is never empty. */
export function addPlace(lib: Library, name: string, kind: PlaceKind, now: number, rooms?: readonly RoomSeed[]): { library: Library; placeId: Id | null } {
  const clean = cleanText(name, LIMITS.name);
  if (clean === '' || lib.places.length >= MAX_PLACES) return { library: lib, placeId: null };
  const from = currentDoc(lib);
  let doc = emptyDoc(now, from.settings.currency);
  doc = { ...doc, profile: { ...doc.profile, homeName: clean, ownerName: from.profile.ownerName }, meta: { ...doc.meta, onboarded: true } };
  doc = addRooms(doc, rooms && rooms.length > 0 ? rooms : starterRooms(kind), now);
  const id = newId();
  return { library: { ...lib, currentId: id, places: [...lib.places, { id, kind, doc }] }, placeId: id };
}

export function renamePlace(lib: Library, id: Id, name: string): Library {
  const clean = cleanText(name, LIMITS.name);
  if (clean === '') return lib;
  return { ...lib, places: lib.places.map((p) => (p.id === id ? { ...p, doc: { ...p.doc, profile: { ...p.doc.profile, homeName: clean } } } : p)) };
}

export function setPlaceKind(lib: Library, id: Id, kind: PlaceKind): Library {
  return { ...lib, places: lib.places.map((p) => (p.id === id ? { ...p, kind } : p)) };
}

/** Removes a place and everything in it. The last place can't be removed: there is always one cabinet. */
export function removePlace(lib: Library, id: Id): Library {
  if (lib.places.length <= 1 || !lib.places.some((p) => p.id === id)) return lib;
  const places = lib.places.filter((p) => p.id !== id);
  return { ...lib, places, currentId: lib.currentId === id ? places[0].id : lib.currentId };
}

/** Items across every place: what the free limit counts. */
export function totalItems(lib: Library): number {
  return lib.places.reduce((n, p) => n + p.doc.items.length, 0);
}

export function totalRooms(lib: Library): number {
  return lib.places.reduce((n, p) => n + p.doc.rooms.length, 0);
}

/** Every photo file any place still points at. */
export function libraryPhotoIds(lib: Library): Set<string> {
  const ids = new Set<string>();
  for (const p of lib.places) for (const id of photoIdsInUse(p.doc)) ids.add(id);
  return ids;
}

/** Every other file (walk-through videos) any place still points at, by file name. */
export function libraryFileNames(lib: Library): Set<string> {
  const names = new Set<string>();
  for (const p of lib.places) for (const name of filesInUse(p.doc).values()) names.add(name);
  return names;
}

/** The videos of every place, largest last, with their file names: a backup leaves out the last ones first if it must. */
export function libraryVideos(lib: Library): { name: string; bytes: number }[] {
  const out: { name: string; bytes: number }[] = [];
  for (const p of lib.places) for (const r of p.doc.rooms) for (const v of r.videos) out.push({ name: `${v.id}.${v.ext}`, bytes: v.bytes });
  return out;
}

export function canAddPlace(lib: Library, isPro: boolean): boolean {
  if (lib.places.length >= MAX_PLACES) return false;
  return isPro || lib.places.length < FREE_PLACE_LIMIT;
}

export interface PlaceSummary {
  id: Id;
  kind: PlaceKind;
  name: string;
  current: boolean;
  count: number;
  rooms: number;
  totalCents: number;
  currency: string;
}

export function placeSummaries(lib: Library): PlaceSummary[] {
  const at = currentPlace(lib).id;
  return lib.places.map((p) => ({
    id: p.id,
    kind: p.kind,
    name: placeName(p),
    current: p.id === at,
    count: p.doc.items.length,
    rooms: p.doc.rooms.length,
    totalCents: p.doc.items.reduce((n, item) => n + itemTotalCents(item), 0),
    currency: p.doc.settings.currency,
  }));
}

function isRecord(v: unknown): v is Record<string, unknown> {
  return typeof v === 'object' && v !== null && !Array.isArray(v);
}

/**
 * Reads what was saved, repairing what it can. A file from before places
 * existed is one home's document: it becomes a library with that one place.
 */
export function parseLibrary(raw: unknown, now: number): Library {
  if (!isRecord(raw) || raw.format !== LIBRARY_FORMAT) return libraryOf(parseDoc(raw, now));
  if (typeof raw.version === 'number' && raw.version > LIBRARY_VERSION) {
    throw new DocError('This was made by a newer version of Plainproof.', 'too-new');
  }
  const seen = new Set<string>();
  const places: Place[] = [];
  for (const entry of Array.isArray(raw.places) ? raw.places.slice(0, MAX_PLACES) : []) {
    if (!isRecord(entry)) continue;
    let doc: Doc;
    try {
      doc = parseDoc(entry.doc, now);
    } catch (e) {
      // A place written by a newer version must not be dropped quietly: refuse the whole file instead.
      if (e instanceof DocError && e.reason === 'too-new') throw e;
      continue;
    }
    let id = isSafeId(entry.id) && !seen.has(entry.id) ? entry.id : newId();
    while (seen.has(id)) id = newId();
    seen.add(id);
    const kind = (PLACE_KINDS as readonly unknown[]).includes(entry.kind) ? (entry.kind as PlaceKind) : 'home';
    places.push({ id, kind, doc });
  }
  if (places.length === 0) throw new DocError('This file could not be read.', 'not-a-document');
  const currentId = typeof raw.currentId === 'string' && seen.has(raw.currentId) ? raw.currentId : places[0].id;
  return { version: LIBRARY_VERSION, currentId, places };
}

export function parseLibraryText(text: string, now: number): Library {
  let raw: unknown;
  try {
    raw = JSON.parse(text);
  } catch {
    throw new DocError('This file could not be read.', 'not-a-document');
  }
  return parseLibrary(raw, now);
}

export function serializeLibrary(lib: Library): string {
  return JSON.stringify({ format: LIBRARY_FORMAT, ...lib });
}

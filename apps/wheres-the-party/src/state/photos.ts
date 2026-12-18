import { useSyncExternalStore } from 'react';

// Real photos of each place, found every week by the photo job
// (photos/build.ts) and published to the wheres-the-party-photos branch of the
// studio repo. Read once per launch; when it can't be read, or a place has none, the drawn cover stays.
// Nothing about the person is sent.

export interface PlacePhoto {
  url: string;
  source: 'Unsplash' | 'Pexels';
  author: string;
  authorUrl: string;
  page: string;
  alt: string;
}

export const PHOTOS_URL = 'https://raw.githubusercontent.com/gamequarryllc/game-studio/wheres-the-party-photos/photos.json';

let places: Record<string, PlacePhoto[]> = {};
let asked = false;
const listeners = new Set<() => void>();

/** Keeps only well-formed photos on https, so a bad file can't break the app. */
export function parsePhotos(raw: unknown): Record<string, PlacePhoto[]> {
  const out: Record<string, PlacePhoto[]> = {};
  const src = (raw as { places?: Record<string, { photos?: unknown[] }> } | null)?.places;
  if (!src || typeof src !== 'object') return out;
  for (const [id, entry] of Object.entries(src)) {
    const list = (entry?.photos ?? []).filter(
      (p): p is PlacePhoto =>
        !!p &&
        typeof (p as PlacePhoto).url === 'string' &&
        (p as PlacePhoto).url.startsWith('https://') &&
        ((p as PlacePhoto).source === 'Unsplash' || (p as PlacePhoto).source === 'Pexels') &&
        typeof (p as PlacePhoto).author === 'string' &&
        typeof (p as PlacePhoto).page === 'string',
    );
    if (list.length > 0) out[id] = list;
  }
  return out;
}

function load() {
  if (asked) return;
  asked = true;
  fetch(PHOTOS_URL)
    .then((r) => (r.ok ? r.json() : null))
    .then((data) => {
      places = parsePhotos(data);
      for (const l of listeners) l();
    })
    .catch(() => {});
}

function subscribe(l: () => void) {
  listeners.add(l);
  load();
  return () => listeners.delete(l);
}

const get = () => places;

/** The first photo of a place, if the photo job has found one. */
export function usePhoto(id: string): PlacePhoto | undefined {
  return useSyncExternalStore(subscribe, get, get)[id]?.[0];
}

export function useAllPhotos(): Record<string, PlacePhoto[]> {
  return useSyncExternalStore(subscribe, get, get);
}

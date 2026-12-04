import { useSyncExternalStore } from 'react';

import { cachePlaces, updateFeed } from '@/domain/doc';
import { dedupe } from '@/domain/merge';
import { sampleEvents } from '@/domain/sample';
import { nightOf } from '@/domain/time';
import type { Event, Region } from '@/domain/types';
import { search as geocode } from '@/platform/geo';
import { defaultFetch, SourceError, type Fetcher } from '@/sources/http';
import { citiesFor, loadCity, loadCityIndex, loadFeed, loadTicketmaster, type CityEntry, type Span } from '@/sources/sources';

import { store } from './store';

// The events for the part of the map that was last looked up. A lookup asks
// every source in turn for the coming eight days around that spot; the map
// screen filters by time and kind from there without asking again.

export type SourceStatus = { name: string; state: 'ok'; count: number } | { name: string; state: 'failed'; reason: string } | { name: string; state: 'off'; reason: string };

export interface EventsSnapshot {
  loading: boolean;
  events: Event[];
  /** Where the last lookup was centred, and how wide. */
  region: Region | null;
  loadedAt: number | null;
  sources: SourceStatus[];
}

let snap: EventsSnapshot = { loading: false, events: [], region: null, loadedAt: null, sources: [] };
const listeners = new Set<() => void>();
let generation = 0;
let fetcher: Fetcher = defaultFetch;
let cityIndex: { at: number; list: CityEntry[] } | null = null;

function emit(next: EventsSnapshot) {
  snap = next;
  for (const l of listeners) l();
}

/** From now until the small hours eight days on: covers every filter. */
export function spanFrom(now: number): Span {
  const today = nightOf(now);
  return { from: now - 3 * 3_600_000, to: new Date(today.getFullYear(), today.getMonth(), today.getDate() + 9, 4).getTime() };
}

async function cities(): Promise<CityEntry[]> {
  if (cityIndex && Date.now() - cityIndex.at < 6 * 3_600_000) return cityIndex.list;
  const list = await loadCityIndex(fetcher);
  cityIndex = { at: Date.now(), list };
  return list;
}

export const events = {
  /** Looks up everything on around the region. A newer lookup replaces an older one still running. */
  async load(region: Region): Promise<void> {
    const mine = ++generation;
    emit({ ...snap, loading: true });
    const doc = store.get();
    const s = doc.settings;
    const now = Date.now();
    const span = spanFrom(now);
    const all: Event[] = [];
    const statuses: SourceStatus[] = [];
    const tasks: Promise<void>[] = [];

    if (s.sample) {
      all.push(...sampleEvents(now));
      statuses.push({ name: 'Sample town', state: 'ok', count: all.length });
    }

    if (s.useTicketmaster && s.ticketmasterKey) {
      tasks.push(
        loadTicketmaster(fetcher, s.ticketmasterKey, region, span).then(
          (list) => {
            all.push(...list);
            statuses.push({ name: 'Ticketmaster', state: 'ok', count: list.length });
          },
          (e: unknown) => {
            statuses.push({ name: 'Ticketmaster', state: 'failed', reason: reason(e) });
          },
        ),
      );
    } else {
      statuses.push({ name: 'Ticketmaster', state: 'off', reason: s.ticketmasterKey ? 'Turned off in Settings.' : 'Needs a free key in Settings.' });
    }

    if (s.useCityFeeds) {
      tasks.push(
        cities()
          .then(async (index) => {
            const near = citiesFor(index, region);
            if (!near.length) {
              statuses.push({ name: 'Local calendars', state: 'off', reason: 'No city file covers this area yet.' });
              return;
            }
            let count = 0;
            for (const city of near) {
              const list = await loadCity(fetcher, city, span);
              count += list.length;
              all.push(...list);
            }
            statuses.push({ name: 'Local calendars', state: 'ok', count });
          })
          .catch((e: unknown) => {
            statuses.push({ name: 'Local calendars', state: 'failed', reason: reason(e) });
          }),
      );
    }

    for (const feed of doc.feeds) {
      tasks.push(
        loadFeed(fetcher, feed, span, store.get().geocache, geocode).then(
          (res) => {
            all.push(...res.events);
            statuses.push({ name: feed.name, state: 'ok', count: res.events.length });
            store.update((d) => updateFeed(cachePlaces(d, res.found), feed.id, { lastOkAt: Date.now(), lastCount: res.events.length, lastError: undefined }));
          },
          (e: unknown) => {
            statuses.push({ name: feed.name, state: 'failed', reason: reason(e) });
            store.update((d) => updateFeed(d, feed.id, { lastError: reason(e) }));
          },
        ),
      );
    }

    await Promise.all(tasks);
    if (mine !== generation) return;
    emit({ loading: false, events: dedupe(all), region, loadedAt: Date.now(), sources: statuses });
  },

  /** Drops what was loaded, so the next look at the map asks again (after a source is added or changed). */
  invalidate(): void {
    cityIndex = null;
    emit({ ...snap, region: null, loadedAt: null });
  },

  get(): EventsSnapshot {
    return snap;
  },

  subscribe(l: () => void): () => void {
    listeners.add(l);
    return () => listeners.delete(l);
  },

  /** Tests only. */
  useFetcher(f: Fetcher): void {
    fetcher = f;
  },
};

function reason(e: unknown): string {
  if (e instanceof SourceError) return e.message;
  return 'Something went wrong reading it.';
}

export function useEvents(): EventsSnapshot {
  return useSyncExternalStore(events.subscribe, events.get, events.get);
}

/** An event by id: from the last lookup, or from the saved list. */
export function findEvent(id: string): Event | undefined {
  return snap.events.find((e) => e.id === id) ?? store.get().saved.find((e) => e.id === id);
}

import { applyFilter, dedupe, groupPins, inView, oneSpot, titleSimilarity } from '../merge';
import { windowFor } from '../time';
import type { Event } from '../types';

const ev = (over: Partial<Event>): Event => ({
  id: Math.random().toString(36),
  title: 'Swing night',
  category: 'dance',
  start: Date.UTC(2026, 11, 5, 0),
  venue: '',
  address: '',
  lat: 27.96,
  lng: -82.44,
  source: 'calendar',
  sourceName: 'x',
  ...over,
});

describe('duplicates', () => {
  test('the same event from two sources is kept once, with the fuller listing', () => {
    const a = ev({ id: 'a', title: 'Thursday Swing Night', source: 'ticketmaster' });
    const b = ev({ id: 'b', title: 'Swing Night (Thursday)', start: a.start + 15 * 60_000, lat: 27.9605, description: 'Lesson at 7', url: 'https://x' });
    const out = dedupe([a, b]);
    expect(out).toHaveLength(1);
    expect(out[0].id).toBe('b');
  });
  test('different events at one venue stay apart', () => {
    expect(dedupe([ev({ id: 'a', title: 'Swing night' }), ev({ id: 'b', title: 'Comedy hour' })])).toHaveLength(2);
    expect(dedupe([ev({ id: 'a' }), ev({ id: 'b', start: Date.UTC(2026, 11, 12, 0) })])).toHaveLength(2);
    expect(dedupe([ev({ id: 'a' }), ev({ id: 'b', lat: 28.1 })])).toHaveLength(2);
  });
  test('the same id twice is kept once', () => {
    expect(dedupe([ev({ id: 'a' }), ev({ id: 'a' })])).toHaveLength(1);
  });
  test('similarity ignores small words and punctuation', () => {
    expect(titleSimilarity('The Swing Night!', 'swing night')).toBe(1);
    expect(titleSimilarity('Salsa', 'Trivia')).toBe(0);
  });
});

describe('filtering', () => {
  const now = new Date(2026, 11, 3, 18).getTime();
  const list = [
    ev({ id: 'tonight', start: new Date(2026, 11, 3, 20).getTime(), price: 'Free' }),
    ev({ id: 'tomorrow', start: new Date(2026, 11, 4, 20).getTime(), category: 'nightlife' }),
  ];
  test('by window and kind', () => {
    expect(applyFilter(list, { window: windowFor('tonight', now), categories: [] }).map((e) => e.id)).toEqual(['tonight']);
    expect(applyFilter(list, { window: windowFor('week', now), categories: ['nightlife'] }).map((e) => e.id)).toEqual(['tomorrow']);
    expect(applyFilter(list, { window: windowFor('week', now), categories: [], freeOnly: true }).map((e) => e.id)).toEqual(['tonight']);
  });
  test('in view, soonest first', () => {
    const region = { lat: 27.96, lng: -82.44, latDelta: 0.1, lngDelta: 0.1 };
    const far = ev({ id: 'far', lat: 30 });
    expect(inView([list[1], list[0], far], region).map((e) => e.id)).toEqual(['tonight', 'tomorrow']);
  });
});

describe('grouping pins', () => {
  const region = { lat: 27.96, lng: -82.45, latDelta: 0.2, lngDelta: 0.2 };
  test('close events share a pin with a count; far ones do not', () => {
    const spots = groupPins([ev({ id: 'a' }), ev({ id: 'b', lat: 27.9601 }), ev({ id: 'c', lat: 27.86, lng: -82.53 })], region);
    expect(spots).toHaveLength(2);
    const group = spots.find((s) => s.events.length === 2)!;
    expect(group.id.startsWith('group:')).toBe(true);
    expect(group.category).toBe('dance');
    expect(oneSpot(group)).toBe(true);
  });
  test('a mixed group has no single kind', () => {
    const spots = groupPins([ev({ id: 'a' }), ev({ id: 'b', category: 'music' })], region);
    expect(spots[0].category).toBeNull();
  });
  test('zoomed right in, only the very same spot groups', () => {
    const tight = { ...region, latDelta: 0.01, lngDelta: 0.01 };
    expect(groupPins([ev({ id: 'a' }), ev({ id: 'b', lat: 27.9605 })], tight)).toHaveLength(2);
    expect(groupPins([ev({ id: 'a' }), ev({ id: 'b' })], tight)).toHaveLength(1);
  });
});

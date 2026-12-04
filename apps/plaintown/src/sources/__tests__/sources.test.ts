import type { Feed } from '@/domain/types';

import type { Fetcher } from '../http';
import { citiesFor, loadFeed, loadTicketmaster } from '../sources';

const span = { from: Date.parse('2026-12-01T00:00:00Z'), to: Date.parse('2026-12-10T00:00:00Z') };
const region = { lat: 27.95, lng: -82.46, latDelta: 0.1, lngDelta: 0.1 };

function fake(routes: Record<string, string | number>): { fetcher: Fetcher; calls: string[] } {
  const calls: string[] = [];
  const fetcher: Fetcher = async (url) => {
    calls.push(url);
    const key = Object.keys(routes).find((k) => url.includes(k));
    const body = key === undefined ? 404 : routes[key];
    return typeof body === 'number' ? { ok: false, status: body, text: async () => '' } : { ok: true, status: 200, text: async () => body };
  };
  return { fetcher, calls };
}

const ics = (loc: string) =>
  ['BEGIN:VCALENDAR', 'X-WR-CALNAME:Library events', 'BEGIN:VEVENT', 'UID:1', 'DTSTART:20261205T000000Z', 'SUMMARY:Story time', `LOCATION:${loc}`, 'END:VEVENT', 'END:VCALENDAR'].join('\n');

const feed = (url: string): Feed => ({ id: 'f', url, name: 'My calendar', kind: 'calendar', addedAt: 0 });

describe('Ticketmaster', () => {
  test('pages until done and maps events', async () => {
    const page = (n: number, total: number) =>
      JSON.stringify({
        _embedded: { events: [{ id: `e${n}`, name: 'Concert', dates: { start: { dateTime: '2026-12-05T01:00:00Z' } }, classifications: [{ segment: { name: 'Music' } }], _embedded: { venues: [{ name: 'V', location: { latitude: '27.9', longitude: '-82.4' } }] } }] },
        page: { totalPages: total },
      });
    const { fetcher, calls } = fake({ 'page=0': page(0, 2), 'page=1': page(1, 2) });
    const list = await loadTicketmaster(fetcher, 'KEY', region, span);
    expect(list.map((e) => e.id)).toEqual(['tm:e0', 'tm:e1']);
    expect(calls).toHaveLength(2);
    expect(calls[0]).toContain('apikey=KEY');
    expect(calls[0]).toContain('latlong=27.9500,-82.4600');
  });
  test('a refused key says so', async () => {
    const { fetcher } = fake({ ticketmaster: 401 });
    await expect(loadTicketmaster(fetcher, 'bad', region, span)).rejects.toThrow('did not accept the key');
  });
});

describe('calendar links', () => {
  test('looks places up once and reports what it found', async () => {
    const { fetcher } = fake({ 'cal.ics': ics('Main Library, 900 N Ashley Dr, Tampa') });
    const geocode = jest.fn(async () => ({ lat: 27.95, lng: -82.46 }));
    const res = await loadFeed(fetcher, feed('https://lib.example/cal.ics'), span, {}, geocode);
    expect(res.events).toHaveLength(1);
    expect(res.events[0]).toMatchObject({ category: 'family', venue: 'Main Library', lat: 27.95 });
    expect(res.name).toBe('Library events');
    expect(geocode).toHaveBeenCalledTimes(1);
    // With the place remembered, no second lookup.
    const again = await loadFeed(fetcher, feed('https://lib.example/cal.ics'), span, res.found, geocode);
    expect(again.events).toHaveLength(1);
    expect(geocode).toHaveBeenCalledTimes(1);
  });
  test('an address that is not a calendar says so', async () => {
    const { fetcher } = fake({ 'cal.ics': '<html>' });
    await expect(loadFeed(fetcher, feed('https://x.example/cal.ics'), span, {}, async () => null)).rejects.toThrow('not a calendar');
  });
  test('a website falls back from WordPress to its ical feed', async () => {
    const { fetcher, calls } = fake({ 'wp-json': 404, '?ical=1': ics('Hall, 1 Main St') });
    const res = await loadFeed(fetcher, feed('dance.example.com'), span, {}, async () => ({ lat: 1, lng: 2 }));
    expect(res.events).toHaveLength(1);
    expect(calls.some((c) => c.includes('wp-json/tribe'))).toBe(true);
  });
  test('a WordPress site is read page by page', async () => {
    const body = JSON.stringify({ events: [{ id: 3, title: 'Salsa night', utc_start_date: '2026-12-05 00:00:00', venue: { venue: 'Studio', geo_lat: 27.9, geo_lng: -82.4 } }], total_pages: 1 });
    const { fetcher } = fake({ 'wp-json/tribe/events/v1/events': body });
    const res = await loadFeed(fetcher, feed('https://salsa.example/events'), span, {}, async () => null);
    expect(res.events[0]).toMatchObject({ id: 'wp:f:3', category: 'dance' });
  });
});

describe('city files', () => {
  test('picks the cities that touch the view', () => {
    const index = [
      { id: 'tampa', name: 'Tampa', lat: 27.95, lng: -82.46, radiusKm: 30 },
      { id: 'far', name: 'Far', lat: 40, lng: -100, radiusKm: 30 },
    ];
    expect(citiesFor(index, region).map((c) => c.id)).toEqual(['tampa']);
  });
});

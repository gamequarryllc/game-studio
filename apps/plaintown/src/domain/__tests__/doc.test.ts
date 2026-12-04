import { navLinks } from '../directions';
import { addFeed, cachePlaces, emptyDoc, parseDocText, pruneSaved, removeFeed, serializeDoc, setSettings, toggleSaved } from '../doc';
import { distanceKm, movedFar, regionFromCamera, regionRadiusKm } from '../geo';
import { sampleEvents } from '../sample';
import { windowFor, inWindow } from '../time';
import type { Event } from '../types';

const e: Event = { id: 'x', title: 'Swing', category: 'dance', start: 1000, venue: '', address: '', lat: 1, lng: 2, source: 'sample', sourceName: 's' };

describe('the saved document', () => {
  test('round trip', () => {
    let doc = setSettings(emptyDoc(), { onboarded: true, ticketmasterKey: 'k', navApp: 'google' });
    doc = toggleSaved(doc, e);
    doc = addFeed(doc, { id: 'f', url: 'https://x/cal.ics', name: 'Cal', kind: 'calendar', addedAt: 1 });
    doc = cachePlaces(doc, { 'cuban club': { lat: 1, lng: 2 }, nowhere: null });
    doc = { ...doc, lastCamera: { lat: 1, lng: 2, zoom: 12 } };
    expect(parseDocText(serializeDoc(doc))).toEqual(doc);
  });
  test('damaged parts are dropped, the rest kept', () => {
    const doc = parseDocText(JSON.stringify({ settings: { onboarded: true, navApp: 'boat' }, saved: [e, { id: 1 }], feeds: [{ id: 'f' }], geocache: { a: 'x' } }));
    expect(doc.settings.onboarded).toBe(true);
    expect(doc.settings.navApp).toBe('ask');
    expect(doc.saved).toHaveLength(1);
    expect(doc.feeds).toHaveLength(0);
    expect(doc.geocache).toEqual({});
  });
  test('not JSON throws, so the store can try the spare copy', () => {
    expect(() => parseDocText('{')).toThrow();
  });
  test('saving twice unsaves; feeds are not added twice; old saved events go', () => {
    const doc = toggleSaved(toggleSaved(emptyDoc(), e), e);
    expect(doc.saved).toHaveLength(0);
    const f = { id: 'f', url: 'u', name: 'n', kind: 'calendar' as const, addedAt: 0 };
    expect(addFeed(addFeed(emptyDoc(), f), { ...f, id: 'g' }).feeds).toHaveLength(1);
    expect(removeFeed(addFeed(emptyDoc(), f), 'f').feeds).toHaveLength(0);
    expect(pruneSaved(toggleSaved(emptyDoc(), e), 3 * 86_400_000).saved).toHaveLength(0);
  });
  test('the place cache stays bounded', () => {
    const many: Record<string, null> = {};
    for (let i = 0; i < 2100; i++) many[`p${i}`] = null;
    expect(Object.keys(cachePlaces(emptyDoc(), many).geocache)).toHaveLength(2000);
  });
});

describe('directions', () => {
  const to = { lat: 27.959, lng: -82.44, name: 'Cuban Club' };
  test('Apple, Google and Waze links', () => {
    expect(navLinks(to, 'apple').app).toBe('https://maps.apple.com/?daddr=27.959000,-82.440000&q=Cuban%20Club&dirflg=d');
    expect(navLinks(to, 'google')).toEqual({ app: 'comgooglemaps://?daddr=27.959000,-82.440000&directionsmode=driving', web: 'https://www.google.com/maps/dir/?api=1&destination=27.959000,-82.440000&travelmode=driving' });
    expect(navLinks(to, 'waze').web).toBe('https://waze.com/ul?ll=27.959000,-82.440000&navigate=yes');
  });
});

describe('map geometry', () => {
  test('distance', () => {
    expect(distanceKm({ lat: 27.95, lng: -82.46 }, { lat: 28.54, lng: -81.38 })).toBeGreaterThan(120);
  });
  test('a city view covers a few kilometres', () => {
    const r = regionFromCamera({ lat: 27.95, lng: -82.46, zoom: 12.5 });
    expect(regionRadiusKm(r)).toBeGreaterThan(5);
    expect(regionRadiusKm(r)).toBeLessThan(25);
  });
  test('moving far asks for a new lookup; nudging does not', () => {
    const r = { lat: 27.95, lng: -82.46, latDelta: 0.1, lngDelta: 0.1 };
    expect(movedFar(null, r)).toBe(true);
    expect(movedFar(r, { ...r, lat: 27.951 })).toBe(false);
    expect(movedFar(r, { ...r, lat: 28.5 })).toBe(true);
    expect(movedFar(r, { ...r, lngDelta: 0.5, latDelta: 0.5 })).toBe(true);
  });
});

describe('the sample town', () => {
  test.each([9, 17, 21, 23, 1, 2, 3])('tonight always has something at %i:00', (hour) => {
    const now = new Date(2026, 11, 3, hour, 10).getTime();
    const tonight = sampleEvents(now).filter((x) => inWindow(x, windowFor('tonight', now)));
    expect(tonight.length).toBeGreaterThan(0);
  });
  test('every filter has something and every id is unique', () => {
    const now = new Date(2026, 11, 3, 12).getTime();
    const list = sampleEvents(now);
    for (const kind of ['tomorrow', 'weekend', 'week'] as const) expect(list.some((x) => inWindow(x, windowFor(kind, now)))).toBe(true);
    expect(new Set(list.map((x) => x.id)).size).toBe(list.length);
  });
});

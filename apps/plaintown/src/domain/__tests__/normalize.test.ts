import { classify } from '../categories';
import { cleanText, feedTarget, fromCityFile, fromIcs, fromTicketmaster, fromTribe, splitLocation } from '../normalize';

describe('kinds of event from their words', () => {
  test.each([
    ['Thursday Night Swing at the Cuban Club', 'dance'],
    ['Lindy Hop beginner series', 'dance'],
    ['Ybor Halloween Pub Crawl', 'nightlife'],
    ['Trivia Tuesday', 'nightlife'],
    ['Volunteer: Beach cleanup', 'volunteer'],
    ['Food bank sorting shift', 'volunteer'],
    ['Stand-up comedy showcase', 'stage'],
    ['Jazz on the lawn', 'music'],
    ['Saturday Farmers Market', 'food'],
    ['Board game night', 'social'],
    ['Story time for toddlers', 'family'],
    ['Lecture: the history of the cigar city', 'arts'],
  ])('%s → %s', (title, cat) => {
    expect(classify(title)).toBe(cat);
  });
  test('falls back to the description, then to the fallback', () => {
    expect(classify('Thursday at the hall', 'Live band and swing dancing all night')).toBe('dance');
    expect(classify('Something', '', 'arts')).toBe('arts');
  });
});

describe('Ticketmaster', () => {
  const base = {
    id: 'G5v',
    name: 'Comedy Night',
    url: 'https://www.ticketmaster.com/x',
    dates: { start: { dateTime: '2026-12-05T01:00:00Z' } },
    classifications: [{ segment: { name: 'Arts & Theatre' }, genre: { name: 'Comedy' } }],
    priceRanges: [{ min: 25, max: 45, currency: 'USD' }],
    _embedded: { venues: [{ name: 'Tampa Theatre', address: { line1: '711 N Franklin St' }, city: { name: 'Tampa' }, state: { stateCode: 'FL' }, location: { latitude: '27.95', longitude: '-82.458' } }] },
  };
  test('reads the main fields', () => {
    const e = fromTicketmaster(base)!;
    expect(e).toMatchObject({ id: 'tm:G5v', title: 'Comedy Night', category: 'stage', venue: 'Tampa Theatre', address: '711 N Franklin St, Tampa, FL', lat: 27.95, lng: -82.458, price: '$25 to $45', source: 'ticketmaster' });
    expect(e.start).toBe(Date.parse('2026-12-05T01:00:00Z'));
  });
  test('music and sports segments', () => {
    expect(fromTicketmaster({ ...base, classifications: [{ segment: { name: 'Music' }, genre: { name: 'Rock' } }] })!.category).toBe('music');
    expect(fromTicketmaster({ ...base, classifications: [{ segment: { name: 'Sports' } }] })!.category).toBe('sports');
  });
  test('skips events with no place, or cancelled', () => {
    expect(fromTicketmaster({ ...base, _embedded: { venues: [{ name: 'x' }] } })).toBeNull();
    expect(fromTicketmaster({ ...base, dates: { ...base.dates, status: { code: 'cancelled' } } })).toBeNull();
  });
  test('a date with no time is all day', () => {
    const e = fromTicketmaster({ ...base, dates: { start: { localDate: '2026-12-05' } } })!;
    expect(e.allDay).toBe(true);
    expect(new Date(e.start).getDate()).toBe(5);
  });
});

describe('WordPress events', () => {
  test('reads a tribe event and cleans its HTML', () => {
    const e = fromTribe(
      {
        id: 7,
        title: 'Swing &amp; Blues Social',
        description: '<p>Lesson at 7&nbsp;PM.</p><p>Dancing after.</p>',
        url: 'https://dance.example/event/7',
        utc_start_date: '2026-12-05 00:30:00',
        utc_end_date: '2026-12-05 03:30:00',
        cost: '$10',
        venue: { venue: 'The Hall', address: '1 Main St', city: 'Tampa', geo_lat: '27.9', geo_lng: '-82.4' },
      },
      { id: 'f1', name: 'Dance site' },
    )!;
    expect(e).toMatchObject({ id: 'wp:f1:7', title: 'Swing & Blues Social', category: 'dance', venue: 'The Hall', address: '1 Main St, Tampa', lat: 27.9, lng: -82.4, price: '$10' });
    expect(e.description).toBe('Lesson at 7 PM.\n\nDancing after.');
    expect(e.start).toBe(Date.parse('2026-12-05T00:30:00Z'));
  });
  test('an event with no venue has no place yet', () => {
    const e = fromTribe({ id: 1, title: 'x', utc_start_date: '2026-12-05 00:30:00', venue: [] }, { id: 'f', name: 'n' })!;
    expect(Number.isNaN(e.lat)).toBe(true);
  });
  test('cost of zero reads as free', () => {
    expect(fromTribe({ id: 1, title: 'x', utc_start_date: '2026-12-05 00:30:00', cost: '0' }, { id: 'f', name: 'n' })!.price).toBe('Free');
  });
});

describe('calendar events', () => {
  test('location split and a link found in the description', () => {
    expect(splitLocation('Cuban Club, 2010 N Avenida, Tampa')).toEqual({ venue: 'Cuban Club', address: '2010 N Avenida, Tampa' });
    expect(splitLocation('2010 N Avenida, Tampa')).toEqual({ venue: '', address: '2010 N Avenida, Tampa' });
    const e = fromIcs(
      { uid: 'u', title: 'Volunteer day', description: 'Sign up at https://x.org/signup free lunch', location: 'Park, 1 Rd', url: '', categories: [], start: 1, allDay: false },
      { id: 'f', name: 'Parks' },
      { lat: 1, lng: 2 },
    )!;
    expect(e.url).toBe('https://x.org/signup');
    expect(e.category).toBe('volunteer');
    expect(e.price).toBe('Free');
  });
  test('an event with no place is left off the map', () => {
    expect(fromIcs({ uid: 'u', title: 'x', description: '', location: 'Online', url: '', categories: [], start: 1, allDay: false }, { id: 'f', name: 'n' }, null)).toBeNull();
  });
});

describe('city files', () => {
  test('checks every field', () => {
    expect(fromCityFile({ id: 'a', title: 't', start: 1, lat: 1, lng: 2, category: 'dance', url: 'javascript:alert(1)' })).toMatchObject({ id: 'city:a', category: 'dance', url: undefined });
    expect(fromCityFile({ id: 'a', title: 't', start: 'x', lat: 1, lng: 2 })).toBeNull();
    expect(fromCityFile(null)).toBeNull();
    expect(fromCityFile({ id: 'a', title: 'Pub crawl', start: 1, lat: 1, lng: 2, category: 'nope' })!.category).toBe('nightlife');
  });
});

describe('links people paste', () => {
  test('webcal becomes https', () => {
    expect(feedTarget('webcal://example.org/cal.ics')).toEqual({ kind: 'calendar', url: 'https://example.org/cal.ics' });
  });
  test('a Google Calendar embed link becomes its ics file', () => {
    expect(feedTarget('https://calendar.google.com/calendar/embed?src=abc%40group.calendar.google.com&ctz=America%2FNew_York')).toEqual({
      kind: 'calendar',
      url: 'https://calendar.google.com/calendar/ical/abc%40group.calendar.google.com/public/basic.ics',
    });
  });
  test('a website becomes its WordPress events address', () => {
    expect(feedTarget('swingdance.example.com/events/')).toEqual({ kind: 'wordpress', url: 'https://swingdance.example.com/wp-json/tribe/events/v1/events' });
  });
  test('rubbish is refused', () => {
    expect(feedTarget('')).toBeNull();
    expect(feedTarget('not a link')).toBeNull();
  });
  test('cleanText', () => {
    expect(cleanText('Tom &amp; Jerry&#8217;s <b>show</b>')).toBe('Tom & Jerry’s show');
  });
});

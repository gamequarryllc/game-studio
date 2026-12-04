import { calendarName, parseDuration, parseIcs } from '../ics';
import { resolveZone, wallToMs } from '../tz';

const utc = (s: string) => Date.parse(s);
// Tests run in the zone package.json sets; the local date is what a person there would see.
const localDate = (ms: number) => { const d = new Date(ms); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`; };
const cal = (body: string) => `BEGIN:VCALENDAR\r\nVERSION:2.0\r\nX-WR-CALNAME:Swing Society\r\n${body}\r\nEND:VCALENDAR\r\n`;

describe('time zones', () => {
  test('wall time in a named zone', () => {
    expect(wallToMs({ y: 2026, mo: 12, d: 3, h: 19, mi: 30, s: 0 }, 'America/New_York')).toBe(utc('2026-12-04T00:30:00Z'));
    expect(wallToMs({ y: 2026, mo: 7, d: 3, h: 19, mi: 30, s: 0 }, 'America/New_York')).toBe(utc('2026-07-03T23:30:00Z'));
    expect(wallToMs({ y: 2026, mo: 12, d: 3, h: 19, mi: 0, s: 0 }, 'America/Los_Angeles')).toBe(utc('2026-12-04T03:00:00Z'));
  });
  test('windows names, prefixes and unknown zones', () => {
    expect(resolveZone('Eastern Standard Time')).toBe('America/New_York');
    expect(resolveZone('/mozilla.org/20070129_1/America/Chicago')).toBe('America/Chicago');
    expect(resolveZone('Not/AZone')).toBeNull();
    expect(resolveZone('UTC')).toBe('UTC');
  });
});

describe('durations', () => {
  test('reads hours, minutes, days and weeks', () => {
    expect(parseDuration('PT1H30M')).toBe(90 * 60_000);
    expect(parseDuration('P1D')).toBe(86_400_000);
    expect(parseDuration('P1W')).toBe(7 * 86_400_000);
    expect(parseDuration('nonsense')).toBeNull();
  });
});

describe('calendar files', () => {
  const from = utc('2026-12-01T00:00:00Z');
  const to = utc('2026-12-31T00:00:00Z');

  test('a plain event with folding, escapes, geo and a link', () => {
    const text = cal(
      [
        'BEGIN:VEVENT',
        'UID:abc@x',
        'DTSTART;TZID=America/New_York:20261205T200000',
        'DTEND;TZID=America/New_York:20261205T230000',
        'SUMMARY:Swing dance\\, live band',
        'DESCRIPTION:Lesson at 7.\\nDance at 8. Mo',
        ' re info inside.',
        'LOCATION:Cuban Club\\, 2010 N Avenida Republica de Cuba\\, Tampa',
        'GEO:27.959;-82.44',
        'URL:https://example.org/swing',
        'BEGIN:VALARM',
        'TRIGGER:-PT15M',
        'DESCRIPTION:Reminder',
        'END:VALARM',
        'END:VEVENT',
      ].join('\r\n'),
    );
    const [e] = parseIcs(text, from, to);
    expect(e.title).toBe('Swing dance, live band');
    expect(e.description).toBe('Lesson at 7.\nDance at 8. More info inside.');
    expect(e.location).toBe('Cuban Club, 2010 N Avenida Republica de Cuba, Tampa');
    expect(e.geo).toEqual({ lat: 27.959, lng: -82.44 });
    expect(e.start).toBe(utc('2026-12-06T01:00:00Z'));
    expect(e.end).toBe(utc('2026-12-06T04:00:00Z'));
    expect(e.url).toBe('https://example.org/swing');
    expect(calendarName(text)).toBe('Swing Society');
  });

  test('a weekly class keeps its local hour across the clock change and honours EXDATE', () => {
    const text = cal(
      [
        'BEGIN:VEVENT',
        'UID:weekly@x',
        'DTSTART;TZID=America/New_York:20261015T193000',
        'DURATION:PT3H',
        'RRULE:FREQ=WEEKLY;BYDAY=TH',
        'EXDATE;TZID=America/New_York:20261105T193000',
        'SUMMARY:Thursday swing',
        'END:VEVENT',
      ].join('\r\n'),
    );
    const list = parseIcs(text, utc('2026-10-20T00:00:00Z'), utc('2026-11-20T00:00:00Z'));
    const starts = list.map((e) => new Date(e.start).toISOString());
    expect(starts).toEqual(['2026-10-22T23:30:00.000Z', '2026-10-29T23:30:00.000Z', '2026-11-13T00:30:00.000Z', '2026-11-20T00:30:00.000Z'].slice(0, 3));
    expect(list.every((e) => e.end === e.start + 3 * 3_600_000)).toBe(true);
    // Each time gets its own id.
    expect(new Set(list.map((e) => e.uid)).size).toBe(list.length);
  });

  test('count, until and interval', () => {
    const byCount = parseIcs(cal(['BEGIN:VEVENT', 'UID:c', 'DTSTART:20261201T180000Z', 'RRULE:FREQ=DAILY;COUNT=3', 'SUMMARY:x', 'END:VEVENT'].join('\n')), from, to);
    expect(byCount).toHaveLength(3);
    const byUntil = parseIcs(cal(['BEGIN:VEVENT', 'UID:u', 'DTSTART:20261201T180000Z', 'RRULE:FREQ=WEEKLY;INTERVAL=2;UNTIL=20261222T000000Z', 'SUMMARY:x', 'END:VEVENT'].join('\n')), from, to);
    expect(byUntil.map((e) => new Date(e.start).getUTCDate())).toEqual([1, 15]);
  });

  test('monthly on the second Tuesday and on the last Friday', () => {
    const second = parseIcs(cal(['BEGIN:VEVENT', 'UID:m', 'DTSTART;TZID=America/New_York:20260908T190000', 'RRULE:FREQ=MONTHLY;BYDAY=2TU', 'SUMMARY:x', 'END:VEVENT'].join('\n')), utc('2026-10-01T00:00:00Z'), utc('2027-01-01T00:00:00Z'));
    expect(second.map((e) => localDate(e.start))).toEqual(['2026-10-13', '2026-11-10', '2026-12-08']);
    const last = parseIcs(cal(['BEGIN:VEVENT', 'UID:l', 'DTSTART;TZID=America/New_York:20260925T190000', 'RRULE:FREQ=MONTHLY;BYDAY=-1FR', 'SUMMARY:x', 'END:VEVENT'].join('\n')), utc('2026-10-01T00:00:00Z'), utc('2027-01-01T00:00:00Z'));
    expect(last.map((e) => localDate(e.start))).toEqual(['2026-10-30', '2026-11-27', '2026-12-25']);
  });

  test('a moved and a cancelled time of a repeating event', () => {
    const text = cal(
      [
        'BEGIN:VEVENT',
        'UID:r',
        'DTSTART:20261201T000000Z',
        'RRULE:FREQ=WEEKLY;COUNT=3',
        'SUMMARY:Weekly',
        'END:VEVENT',
        'BEGIN:VEVENT',
        'UID:r',
        'RECURRENCE-ID:20261208T000000Z',
        'DTSTART:20261208T020000Z',
        'SUMMARY:Weekly (moved)',
        'END:VEVENT',
        'BEGIN:VEVENT',
        'UID:r',
        'RECURRENCE-ID:20261215T000000Z',
        'DTSTART:20261215T000000Z',
        'STATUS:CANCELLED',
        'SUMMARY:Weekly',
        'END:VEVENT',
      ].join('\n'),
    );
    const list = parseIcs(text, from, to);
    expect(list.map((e) => [e.title, new Date(e.start).toISOString()])).toEqual([
      ['Weekly', '2026-12-01T00:00:00.000Z'],
      ['Weekly (moved)', '2026-12-08T02:00:00.000Z'],
    ]);
  });

  test('all-day events, cancelled events and events outside the window', () => {
    const text = cal(
      [
        'BEGIN:VEVENT', 'UID:a', 'DTSTART;VALUE=DATE:20261212', 'SUMMARY:Market', 'END:VEVENT',
        'BEGIN:VEVENT', 'UID:b', 'DTSTART:20261212T180000Z', 'STATUS:CANCELLED', 'SUMMARY:Gone', 'END:VEVENT',
        'BEGIN:VEVENT', 'UID:c', 'DTSTART:20270212T180000Z', 'SUMMARY:Later', 'END:VEVENT',
      ].join('\n'),
    );
    const list = parseIcs(text, from, to);
    expect(list).toHaveLength(1);
    expect(list[0].allDay).toBe(true);
    expect(new Date(list[0].start).getDate()).toBe(12);
  });

  test('a damaged file gives what it can and never throws', () => {
    expect(parseIcs('garbage', from, to)).toEqual([]);
    expect(parseIcs(cal('BEGIN:VEVENT\nSUMMARY:no start\nEND:VEVENT'), from, to)).toEqual([]);
    expect(() => parseIcs(cal('BEGIN:VEVENT\nDTSTART:2026\nRRULE:FREQ=SECONDLY\nEND:VEVENT'), from, to)).not.toThrow();
  });

  test('a long-running daily rule stops at the window', () => {
    const list = parseIcs(cal(['BEGIN:VEVENT', 'UID:d', 'DTSTART:20200101T120000Z', 'RRULE:FREQ=DAILY', 'SUMMARY:x', 'END:VEVENT'].join('\n')), from, to);
    expect(list.length).toBe(30);
  });
});

import { clock, dayName, inWindow, nextDays, shortWhen, when, windowFor } from '../time';

// Tests run in America/Los_Angeles (package.json); none depend on which zone it is.
const at = (y: number, mo: number, d: number, h = 0, mi = 0) => new Date(y, mo - 1, d, h, mi).getTime();

describe('time windows', () => {
  // 2026-12-03 is a Thursday.
  const thu6pm = at(2026, 12, 3, 18);

  test('tonight runs from now to 4 AM', () => {
    const w = windowFor('tonight', thu6pm);
    expect(w.from).toBe(thu6pm);
    expect(w.to).toBe(at(2026, 12, 4, 4));
  });

  test('at 1 AM, tonight is still the night before', () => {
    const w = windowFor('tonight', at(2026, 12, 4, 1));
    expect(w.to).toBe(at(2026, 12, 4, 4));
  });

  test('from 2 AM, tonight means the coming evening', () => {
    const w = windowFor('tonight', at(2026, 12, 4, 3));
    expect(w.to).toBe(at(2026, 12, 5, 4));
    expect(windowFor('tomorrow', at(2026, 12, 4, 3)).from).toBe(at(2026, 12, 5, 5));
  });

  test('tomorrow is 5 AM to 4 AM the day after', () => {
    const w = windowFor('tomorrow', thu6pm);
    expect(w.from).toBe(at(2026, 12, 4, 5));
    expect(w.to).toBe(at(2026, 12, 5, 4));
  });

  test('on a weekday the weekend is Friday 5 PM to Monday 4 AM', () => {
    const w = windowFor('weekend', at(2026, 11, 30, 9)); // Monday
    expect(w.from).toBe(at(2026, 12, 4, 17));
    expect(w.to).toBe(at(2026, 12, 7, 4));
  });

  test('on Saturday the weekend starts now', () => {
    const sat = at(2026, 12, 5, 11);
    const w = windowFor('weekend', sat);
    expect(w.from).toBe(sat);
    expect(w.to).toBe(at(2026, 12, 7, 4));
  });

  test('Friday evening counts as the weekend, Friday morning does not', () => {
    expect(windowFor('weekend', at(2026, 12, 4, 18)).from).toBe(at(2026, 12, 4, 18));
    expect(windowFor('weekend', at(2026, 12, 4, 9)).from).toBe(at(2026, 12, 4, 17));
  });

  test('Sunday night still counts until Monday 4 AM', () => {
    const w = windowFor('weekend', at(2026, 12, 6, 22));
    expect(w.to).toBe(at(2026, 12, 7, 4));
  });

  test('a picked day runs 5 AM to 4 AM, and today starts from now', () => {
    const w = windowFor('day', thu6pm, at(2026, 12, 9));
    expect(w.from).toBe(at(2026, 12, 9, 5));
    expect(w.to).toBe(at(2026, 12, 10, 4));
    expect(windowFor('day', thu6pm, at(2026, 12, 3)).from).toBe(thu6pm);
  });

  test('the week runs eight nights', () => {
    expect(windowFor('week', thu6pm).to).toBe(at(2026, 12, 11, 4));
  });

  test('windows keep their hours across the clock change', () => {
    // 2026-11-01 is when clocks go back in New York.
    const w = windowFor('tomorrow', at(2026, 10, 31, 12));
    expect(new Date(w.from).getHours()).toBe(5);
    expect(new Date(w.to).getHours()).toBe(4);
  });
});

describe('in a window', () => {
  const w = windowFor('tonight', at(2026, 12, 3, 18));
  test('an event that already started but is still on counts', () => {
    expect(inWindow({ start: at(2026, 12, 3, 17), end: at(2026, 12, 3, 20) }, w)).toBe(true);
  });
  test('an event that ended does not', () => {
    expect(inWindow({ start: at(2026, 12, 3, 15), end: at(2026, 12, 3, 17) }, w)).toBe(false);
  });
  test('no end time is taken as two hours', () => {
    expect(inWindow({ start: at(2026, 12, 3, 16, 30) }, w)).toBe(true);
    expect(inWindow({ start: at(2026, 12, 3, 15, 30) }, w)).toBe(false);
  });
  test('tomorrow is not tonight', () => {
    expect(inWindow({ start: at(2026, 12, 4, 19) }, w)).toBe(false);
  });
});

describe('wording', () => {
  const now = at(2026, 12, 3, 18);
  test('clock', () => {
    expect(clock(at(2026, 12, 3, 20))).toBe('8 PM');
    expect(clock(at(2026, 12, 3, 9, 5))).toBe('9:05 AM');
    expect(clock(at(2026, 12, 3, 0, 30))).toBe('12:30 AM');
    expect(clock(at(2026, 12, 3, 12))).toBe('12 PM');
  });
  test('day names', () => {
    expect(dayName(at(2026, 12, 3, 20), now)).toBe('Tonight');
    expect(dayName(at(2026, 12, 4, 1), now)).toBe('Tonight');
    expect(dayName(at(2026, 12, 4, 10), now)).toBe('Tomorrow');
    expect(dayName(at(2026, 12, 6, 10), now)).toBe('Sunday');
    expect(dayName(at(2026, 12, 12, 10), now)).toBe('Sat, Dec 12');
  });
  test('in the small hours, 4:30 AM is today and 3:50 AM is still tonight', () => {
    const late = at(2026, 12, 4, 3, 40);
    expect(dayName(at(2026, 12, 4, 4, 30), late)).toBe('Today');
    expect(dayName(at(2026, 12, 4, 3, 50), late)).toBe('Tonight');
    expect(dayName(at(2026, 12, 4, 20), late)).toBe('Tonight');
    expect(shortWhen({ start: at(2026, 12, 4, 20) }, late)).toBe('8 PM');
  });
  test('when', () => {
    expect(when({ start: at(2026, 12, 3, 20), end: at(2026, 12, 3, 23) }, now)).toBe('Tonight, 8 to 11 PM');
    expect(when({ start: at(2026, 12, 4, 10, 30), end: at(2026, 12, 4, 13) }, now)).toBe('Tomorrow, 10:30 AM to 1 PM');
    expect(when({ start: at(2026, 12, 3, 17), end: at(2026, 12, 3, 22) }, now)).toBe('Happening now, until 10 PM');
    expect(when({ start: at(2026, 12, 6, 0), allDay: true }, now)).toBe('Sunday, all day');
  });
  test('short when', () => {
    expect(shortWhen({ start: at(2026, 12, 3, 20) }, now)).toBe('8 PM');
    expect(shortWhen({ start: at(2026, 12, 5, 14) }, now)).toBe('Sat 2 PM');
    expect(shortWhen({ start: at(2026, 12, 3, 17, 30) }, now)).toBe('Now');
  });
  test('next days start today', () => {
    const days = nextDays(now, 3);
    expect(days).toEqual([at(2026, 12, 3), at(2026, 12, 4), at(2026, 12, 5)]);
  });
});

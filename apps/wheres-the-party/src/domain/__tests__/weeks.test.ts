import { addDays, defaultWeek, overlapDays, rangeLabel, seasonWeeks, weekLabel, weekStartOf , daysBetween, monthGrid, nights } from '../weeks';


describe('weeks', () => {
  it('starts weeks on Saturday', () => {
    expect(weekStartOf('2027-03-13')).toBe('2027-03-13'); // a Saturday
    expect(weekStartOf('2027-03-19')).toBe('2027-03-13'); // the Friday after
    expect(weekStartOf('2027-03-20')).toBe('2027-03-20');
    expect(weekStartOf('2027-01-01')).toBe('2026-12-26');
  });

  it('covers February to August in Saturday weeks', () => {
    const weeks = seasonWeeks();
    expect(weeks[0]).toBe('2027-02-06');
    expect(weeks.at(-1)).toBe('2027-08-28');
    expect(weeks).toHaveLength(30);
    for (const w of weeks) expect(weekStartOf(w)).toBe(w);
  });

  it('defaults to the season when today is outside it', () => {
    expect(defaultWeek('2026-12-15')).toBe('2027-02-06');
    expect(defaultWeek('2027-03-16')).toBe('2027-03-13');
    expect(defaultWeek('2027-11-01')).toBe('2027-08-28');
  });

  it('counts shared days inclusively', () => {
    expect(overlapDays('2027-03-26', '2027-03-28', '2027-03-20', '2027-03-26')).toBe(1);
    expect(overlapDays('2027-03-06', '2027-03-27', '2027-03-13', '2027-03-19')).toBe(7);
    expect(overlapDays('2027-04-01', '2027-04-02', '2027-03-20', '2027-03-26')).toBe(0);
  });

  it('labels weeks and ranges the way people say them', () => {
    expect(weekLabel('2027-03-13')).toBe('Mar 13 to 19');
    expect(weekLabel('2027-02-27')).toBe('Feb 27 to Mar 5');
    expect(rangeLabel('2027-05-01', '2027-05-01')).toBe('May 1');
    expect(addDays('2027-02-27', 2)).toBe('2027-03-01');
  });
});

describe('calendar', () => {
  it('lays a month out Sunday first', () => {
    const march = monthGrid(2027, 3); // Mar 1, 2027 is a Monday
    expect(march[0]).toEqual([null, '2027-03-01', '2027-03-02', '2027-03-03', '2027-03-04', '2027-03-05', '2027-03-06']);
    expect(march.flat().filter(Boolean)).toHaveLength(31);
    for (const row of march) expect(row).toHaveLength(7);
    expect(monthGrid(2027, 8)[0][0]).toBe('2027-08-01'); // a Sunday
  });

  it('counts days and nights', () => {
    expect(daysBetween('2027-02-27', '2027-03-02')).toEqual(['2027-02-27', '2027-02-28', '2027-03-01', '2027-03-02']);
    expect(nights('2027-03-13', '2027-03-19')).toBe(6);
  });
});

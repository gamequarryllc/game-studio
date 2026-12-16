import { SCHOOLS, schoolsOff } from '../schools';

describe('schoolsOff', () => {
  it('lists schools whose break overlaps the dates, biggest overlap first', () => {
    const got = schoolsOff('2027-03-15', '2027-03-19').map((s) => s.name);
    expect(got).toContain('Ohio State');
    expect(got).toContain('Florida');
    expect(got).not.toContain('LSU');
    // Off Mar 6 to 14: only brushes the trip.
    expect(got).not.toContain('Duke');
  });
  it('counts a one-day trip inside a break', () => {
    expect(schoolsOff('2027-03-10', '2027-03-10').map((s) => s.name)).toContain('Duke');
  });
  it('finds nobody in summer', () => {
    expect(schoolsOff('2027-07-01', '2027-07-07')).toEqual([]);
  });
  it('has sane dates', () => {
    for (const s of SCHOOLS) {
      expect(s.start <= s.end).toBe(true);
      expect(s.start >= '2027-02-01' && s.end <= '2027-04-30').toBe(true);
    }
  });
});

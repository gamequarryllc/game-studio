import { destination } from '../dataset';
import { crowdDetail, crowdLine, sampleSummary, SHOW_FROM, total } from '../social';

const pcb = destination('panama-city-beach')!;

describe('crowd', () => {
  it('stays quiet until enough people answer', () => {
    expect(crowdLine(null)).toBeNull();
    expect(crowdLine({ counts: { going: 2, planning: 3, interested: 4 }, cells: {} })).toBeNull();
    expect(crowdDetail(null)).toMatch(/^Be one of the first/);
    expect(crowdLine({ counts: { going: 2, planning: 3, interested: SHOW_FROM }, cells: {} })).toBe('15 thinking about it');
    expect(crowdLine({ counts: { going: 120, planning: 3, interested: 4 }, cells: {} })).toBe('120 going');
  });

  it('makes a bigger sample crowd for a busier week, the same every time', () => {
    const packed = sampleSummary(pcb, '2027-03-13', 5.5);
    const quiet = sampleSummary(pcb, '2027-03-13', 1);
    expect(total(packed)).toBeGreaterThan(total(quiet) * 10);
    expect(sampleSummary(pcb, '2027-03-13', 5.5)).toEqual(packed);
    expect(Object.values(packed.cells).some((n) => n >= 3)).toBe(true);
  });
});

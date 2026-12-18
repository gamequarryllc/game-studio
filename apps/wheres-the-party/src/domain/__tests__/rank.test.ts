import { DESTINATIONS, PERIODS } from '../dataset';
import { periodWeight, rankWeek, tierFor , heatByDay, rankRange } from '../rank';
import type { Destination, Period } from '../types';


const dest = (id: string): Destination => ({ id, name: id, state: 'FL', lat: 27, lng: -81, zoom: 12, setting: 'beach', areas: [] });
const period = (over: Partial<Period>): Period => ({
  id: Math.random().toString(),
  destinationId: 'a',
  name: 'x',
  start: '2027-03-13',
  end: '2027-03-19',
  certainty: 'confirmed',
  kind: 'event',
  vibes: ['college'],
  intensity: 3,
  why: 'because it is',
  sourceIds: ['editorial'],
  ...over,
});

describe('ranking', () => {
  it('counts a weekend event in full and a season by its share of the week', () => {
    expect(periodWeight(period({ start: '2027-03-19', end: '2027-03-21' }), '2027-03-13')).toBe(3);
    expect(periodWeight(period({ kind: 'season', start: '2027-03-17', end: '2027-04-30' }), '2027-03-13')).toBeCloseTo(3 * (3 / 7));
    expect(periodWeight(period({ start: '2027-03-20', end: '2027-03-21' }), '2027-03-13')).toBe(0);
  });

  it('trusts confirmed dates a little more than past patterns', () => {
    expect(periodWeight(period({ certainty: 'usual' }), '2027-03-13')).toBeLessThan(periodWeight(period({}), '2027-03-13'));
  });

  it('orders by the strongest reason, with extras adding a little', () => {
    const periods = [period({ destinationId: 'a', intensity: 4 }), period({ destinationId: 'b', intensity: 4 }), period({ destinationId: 'b', intensity: 2 })];
    const ranked = rankWeek([dest('a'), dest('b'), dest('c')], periods, '2027-03-13');
    expect(ranked.map((r) => r.destination.id)).toEqual(['b', 'a']);
    expect(ranked[0].score).toBeCloseTo(4.5);
    expect(ranked[0].reasons[0].period.intensity).toBe(4);
  });

  it('filters by vibe', () => {
    const periods = [period({ destinationId: 'a', vibes: ['festival'] }), period({ destinationId: 'b', vibes: ['college'] })];
    expect(rankWeek([dest('a'), dest('b')], periods, '2027-03-13', 'festival').map((r) => r.destination.id)).toEqual(['a']);
  });

  it('tiers scores', () => {
    expect(tierFor(5)).toBe('packed');
    expect(tierFor(3)).toBe('busy');
    expect(tierFor(1)).toBe('buzz');
  });

  it('puts the spring-break beaches on top in mid-March with the real data', () => {
    const top = rankWeek(DESTINATIONS, PERIODS, '2027-03-13', 'college')
      .slice(0, 3)
      .map((r) => r.destination.id);
    expect(top).toEqual(expect.arrayContaining(['panama-city-beach', 'south-padre-island']));
  });

  it('puts Miami first the week of Ultra and Indio first on Coachella weekends', () => {
    expect(rankWeek(DESTINATIONS, PERIODS, '2027-03-27', 'festival')[0].destination.id).toBe('miami');
    expect(rankWeek(DESTINATIONS, PERIODS, '2027-04-10', 'festival')[0].destination.id).toBe('indio');
  });
});

describe('ranking a chosen range', () => {
  it('counts a season by its share of a short trip', () => {
    const p = period({ kind: 'season', start: '2027-03-14', end: '2027-03-30' });
    expect(periodWeight(p, '2027-03-13', '2027-03-15')).toBeCloseTo(3 * (2 / 3));
    expect(periodWeight(p, '2027-03-14', '2027-03-15')).toBe(3);
  });

  it('finds a festival inside a long range', () => {
    const top = rankRange(DESTINATIONS, PERIODS, '2027-04-05', '2027-04-20', 'festival')[0];
    expect(top.destination.id).toBe('indio');
  });

  it('shades mid-March busier than late August', () => {
    const heat = heatByDay(DESTINATIONS, PERIODS, ['2027-03-15', '2027-08-25']);
    expect(heat.get('2027-03-15')!).toBeGreaterThan(heat.get('2027-08-25')!);
  });
});

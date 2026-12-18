import { DESTINATIONS, PERIODS, SOURCES } from '../dataset';
import { SEASON_FIRST, SEASON_LAST, addDays } from '../weeks';

const VIBES = ['college', 'festival', 'nightlife', 'sports', 'mixed', 'family'];
const ISO = /^\d{4}-\d{2}-\d{2}$/;

describe('curated dataset', () => {
  it('has unique ids', () => {
    expect(new Set(DESTINATIONS.map((d) => d.id)).size).toBe(DESTINATIONS.length);
    expect(new Set(PERIODS.map((p) => p.id)).size).toBe(PERIODS.length);
    expect(new Set(SOURCES.map((s) => s.id)).size).toBe(SOURCES.length);
  });

  it('keeps destinations in the United States', () => {
    for (const d of DESTINATIONS) {
      expect(d.lat).toBeGreaterThan(24);
      expect(d.lat).toBeLessThan(49.5);
      expect(d.lng).toBeGreaterThan(-125);
      expect(d.lng).toBeLessThan(-66);
      expect(d.state).toMatch(/^[A-Z]{2}$/);
      expect(['beach', 'city', 'desert', 'lake', 'forest']).toContain(d.setting);
      for (const a of d.areas) expect(Math.abs(a.lat - d.lat) + Math.abs(a.lng - d.lng)).toBeLessThan(0.3);
    }
  });

  it('gives every period a real destination, valid dates in the season, and a source', () => {
    const dests = new Set(DESTINATIONS.map((d) => d.id));
    const sources = new Set(SOURCES.map((s) => s.id));
    for (const p of PERIODS) {
      expect(dests.has(p.destinationId)).toBe(true);
      expect(p.start).toMatch(ISO);
      expect(p.end).toMatch(ISO);
      expect(p.start <= p.end).toBe(true);
      expect(p.end >= SEASON_FIRST).toBe(true);
      expect(p.start <= addDays(SEASON_LAST, 6)).toBe(true);
      expect(p.intensity).toBeGreaterThanOrEqual(1);
      expect(p.intensity).toBeLessThanOrEqual(5);
      expect(p.vibes.length).toBeGreaterThan(0);
      for (const v of p.vibes) expect(VIBES).toContain(v);
      expect(p.sourceIds.length).toBeGreaterThan(0);
      for (const s of p.sourceIds) expect(sources.has(s)).toBe(true);
      expect(p.why.length).toBeGreaterThan(10);
    }
  });

  it('only calls a date confirmed when a real source backs it', () => {
    for (const p of PERIODS.filter((x) => x.certainty === 'confirmed')) {
      expect(p.sourceIds).not.toContain('editorial');
      for (const s of p.sourceIds) expect(SOURCES.find((x) => x.id === s)?.url).toMatch(/^https:\/\//);
    }
  });

  it('gives every destination at least one reason to go', () => {
    for (const d of DESTINATIONS) expect(PERIODS.some((p) => p.destinationId === d.id)).toBe(true);
  });
});

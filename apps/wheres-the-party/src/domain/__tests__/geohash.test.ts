import { bounds, center, corners, encode } from '../geohash';

describe('geohash', () => {
  it('matches known cells', () => {
    // Reference values from the original geohash definition.
    expect(encode(57.64911, 10.40744, 11)).toBe('u4pruydqqvj');
    expect(encode(42.6, -5.6, 5)).toBe('ezs42');
  });

  it('keeps a point inside its own cell', () => {
    const lat = 26.119;
    const lng = -80.104;
    const cell = encode(lat, lng);
    const b = bounds(cell);
    expect(cell).toHaveLength(6);
    expect(lat).toBeGreaterThanOrEqual(b.south);
    expect(lat).toBeLessThanOrEqual(b.north);
    expect(lng).toBeGreaterThanOrEqual(b.west);
    expect(lng).toBeLessThanOrEqual(b.east);
    expect(encode(center(cell).lat, center(cell).lng)).toBe(cell);
    expect(corners(cell)).toHaveLength(4);
  });

  it('is coarse: about a kilometre, never street level', () => {
    const b = bounds(encode(30.214, -85.87));
    const heightKm = (b.north - b.south) * 111;
    expect(heightKm).toBeGreaterThan(0.5);
    expect(heightKm).toBeLessThan(0.7);
  });

  it('rejects junk', () => {
    expect(() => bounds('a!')).toThrow();
  });
});

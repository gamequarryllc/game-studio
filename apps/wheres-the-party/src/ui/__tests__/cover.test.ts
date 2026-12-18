import { DESTINATIONS } from '@/domain/dataset';

import { coverTime } from '../Cover';

describe('covers', () => {
  it('draws every place at a fixed time of day', () => {
    for (const d of DESTINATIONS) {
      expect(['day', 'golden', 'dusk', 'night']).toContain(coverTime(d));
      expect(coverTime(d)).toBe(coverTime({ id: d.id, setting: d.setting }));
    }
  });

  it('does not draw every place the same way', () => {
    expect(new Set(DESTINATIONS.map((d) => `${d.setting}-${coverTime(d)}`)).size).toBeGreaterThan(5);
  });
});

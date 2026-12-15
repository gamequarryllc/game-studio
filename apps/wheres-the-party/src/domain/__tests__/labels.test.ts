import { LABELLED, labelPlaces } from '../labels';

describe('labelPlaces', () => {
  it('leaves a place as a dot when its name would sit on a better one', () => {
    const got = labelPlaces([
      { id: 'miami', lat: 25.79, lng: -80.13, label: 'Miami' },
      { id: 'ftl', lat: 26.12, lng: -80.1, label: 'Ft. Lauderdale' },
      { id: 'padre', lat: 26.1, lng: -97.16, label: 'South Padre' },
    ]);
    expect([...got]).toEqual(['miami', 'padre']);
  });
  it('keeps names that sit side by side apart', () => {
    const got = labelPlaces([
      { id: 'pcb', lat: 30.18, lng: -85.8, label: 'Panama City Bch' },
      { id: 'daytona', lat: 29.21, lng: -81.02, label: 'Daytona Beach' },
    ]);
    expect([...got]).toEqual(['pcb']);
  });
  it('labels at most a handful', () => {
    const many = Array.from({ length: 30 }, (_, i) => ({ id: String(i), lat: 20 + (i % 6) * 6, lng: -125 + Math.floor(i / 6) * 14, label: 'Abc' }));
    expect(labelPlaces(many).size).toBe(LABELLED);
  });
});

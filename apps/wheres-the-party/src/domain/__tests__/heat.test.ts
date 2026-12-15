import { encode } from '../geohash';
import { heatCells, MIN_PINS } from '../heat';

const a = encode(30.214, -85.87);
const b = encode(30.18, -85.8);
const c = encode(30.2, -85.83);

describe('heat map', () => {
  it('hides cells under the floor', () => {
    const cells = heatCells({ [a]: MIN_PINS - 1, [b]: 10 }, undefined);
    expect(cells.map((x) => x.cell)).toEqual([b]);
    expect(cells[0].level).toBe(1);
  });

  it('always shows your own cell to you', () => {
    const cells = heatCells({ [a]: 1 }, a);
    expect(cells).toHaveLength(1);
    expect(cells[0].mine).toBe(true);
  });

  it('shades by count and draws busier cells last', () => {
    const cells = heatCells({ [a]: 3, [b]: 12, [c]: 6 }, undefined);
    expect(cells.map((x) => x.cell)).toEqual([a, c, b]);
    expect(cells[0].level).toBeLessThan(cells[2].level);
  });
});

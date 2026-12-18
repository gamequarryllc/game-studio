import { center, corners } from './geohash';

// The stay heat map: counts of pins per cell, shaded by how many there are.
// A cell is shown to others only from MIN_PINS up, so a single pin can never
// point at one person's hotel. Your own cell is always shown to you.

export const MIN_PINS = 3;

export interface HeatCell {
  cell: string;
  count: number;
  /** 0..1, for the fill's strength. */
  level: number;
  mine: boolean;
  corners: { lat: number; lng: number }[];
  center: { lat: number; lng: number };
}

export function heatCells(counts: Record<string, number>, myCell: string | undefined): HeatCell[] {
  const shown = Object.entries(counts).filter(([, n]) => n >= MIN_PINS);
  const max = shown.reduce((m, [, n]) => Math.max(m, n), 0);
  const out: HeatCell[] = shown.map(([cell, count]) => ({
    cell,
    count,
    level: max > 0 ? 0.25 + 0.75 * (count / max) : 0,
    mine: cell === myCell,
    corners: corners(cell),
    center: center(cell),
  }));
  if (myCell && !out.some((c) => c.cell === myCell)) {
    out.push({ cell: myCell, count: 0, level: 0.25, mine: true, corners: corners(myCell), center: center(myCell) });
  }
  return out.sort((a, b) => a.level - b.level);
}

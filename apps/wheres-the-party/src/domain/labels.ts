// Which places get a name on the country map. A name is a pill about as wide
// as its text, so the best places get one and anything whose pill would sit on
// a better place's pill stays a dot.

export const LABELLED = 8;

// Sizes in degrees of longitude at the whole-country view (about 7.5 points each; a pill takes about 0.85 a letter).
const PER_CHAR = 0.85;
const PADDING = 3;
const HEIGHT = 4.5;

export interface Labelable {
  id: string;
  lat: number;
  lng: number;
  label: string;
}

export function labelPlaces(ranked: Labelable[]): Set<string> {
  const out: (Labelable & { w: number })[] = [];
  for (const d of ranked) {
    if (out.length >= LABELLED) break;
    const w = d.label.length * PER_CHAR + PADDING;
    // Mercator stretches latitude; scale it into the same units as longitude.
    const k = 1 / Math.cos((d.lat * Math.PI) / 180);
    const hits = out.some((o) => Math.abs(o.lng - d.lng) < (o.w + w) / 2 && Math.abs(o.lat - d.lat) * k < HEIGHT);
    if (!hits) out.push({ ...d, w });
  }
  return new Set(out.map((d) => d.id));
}

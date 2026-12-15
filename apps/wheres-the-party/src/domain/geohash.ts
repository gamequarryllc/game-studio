// Geohash cells. A pin is kept only as its cell (precision 6 is about
// 1.2 km by 0.6 km, a few blocks of a beach strip), never as the exact spot.

const BASE32 = '0123456789bcdefghjkmnpqrstuvwxyz';

export const PIN_PRECISION = 6;

export function encode(lat: number, lng: number, precision = PIN_PRECISION): string {
  let latLo = -90;
  let latHi = 90;
  let lngLo = -180;
  let lngHi = 180;
  let hash = '';
  let bit = 0;
  let ch = 0;
  let even = true;
  while (hash.length < precision) {
    if (even) {
      const mid = (lngLo + lngHi) / 2;
      if (lng >= mid) {
        ch = (ch << 1) | 1;
        lngLo = mid;
      } else {
        ch <<= 1;
        lngHi = mid;
      }
    } else {
      const mid = (latLo + latHi) / 2;
      if (lat >= mid) {
        ch = (ch << 1) | 1;
        latLo = mid;
      } else {
        ch <<= 1;
        latHi = mid;
      }
    }
    even = !even;
    if (++bit === 5) {
      hash += BASE32.charAt(ch);
      bit = 0;
      ch = 0;
    }
  }
  return hash;
}

export interface Bounds {
  south: number;
  west: number;
  north: number;
  east: number;
}

export function bounds(hash: string): Bounds {
  let latLo = -90;
  let latHi = 90;
  let lngLo = -180;
  let lngHi = 180;
  let even = true;
  for (const c of hash.toLowerCase()) {
    const n = BASE32.indexOf(c);
    if (n < 0) throw new Error(`Not a geohash: ${hash}`);
    for (let b = 4; b >= 0; b--) {
      const on = (n >> b) & 1;
      if (even) {
        const mid = (lngLo + lngHi) / 2;
        if (on) lngLo = mid;
        else lngHi = mid;
      } else {
        const mid = (latLo + latHi) / 2;
        if (on) latLo = mid;
        else latHi = mid;
      }
      even = !even;
    }
  }
  return { south: latLo, west: lngLo, north: latHi, east: lngHi };
}

export function center(hash: string): { lat: number; lng: number } {
  const b = bounds(hash);
  return { lat: (b.south + b.north) / 2, lng: (b.west + b.east) / 2 };
}

/** The cell's corners, for drawing it as a polygon. */
export function corners(hash: string): { lat: number; lng: number }[] {
  const b = bounds(hash);
  return [
    { lat: b.south, lng: b.west },
    { lat: b.north, lng: b.west },
    { lat: b.north, lng: b.east },
    { lat: b.south, lng: b.east },
  ];
}

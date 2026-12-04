// Big cities to jump to from Find, for the web preview (which has no
// geocoder) and as suggestions on the iPhone before anything is typed.

import { distanceKm } from './geo';

export interface City {
  name: string;
  region: string;
  lat: number;
  lng: number;
}

export const CITIES: City[] = [
  { name: 'Tampa', region: 'Florida', lat: 27.9506, lng: -82.4572 },
  { name: 'Orlando', region: 'Florida', lat: 28.5384, lng: -81.3789 },
  { name: 'Miami', region: 'Florida', lat: 25.7617, lng: -80.1918 },
  { name: 'Atlanta', region: 'Georgia', lat: 33.749, lng: -84.388 },
  { name: 'Nashville', region: 'Tennessee', lat: 36.1627, lng: -86.7816 },
  { name: 'New Orleans', region: 'Louisiana', lat: 29.9511, lng: -90.0715 },
  { name: 'Austin', region: 'Texas', lat: 30.2672, lng: -97.7431 },
  { name: 'Chicago', region: 'Illinois', lat: 41.8781, lng: -87.6298 },
  { name: 'Minneapolis', region: 'Minnesota', lat: 44.9778, lng: -93.265 },
  { name: 'Denver', region: 'Colorado', lat: 39.7392, lng: -104.9903 },
  { name: 'Seattle', region: 'Washington', lat: 47.6062, lng: -122.3321 },
  { name: 'Portland', region: 'Oregon', lat: 45.5152, lng: -122.6784 },
  { name: 'San Francisco', region: 'California', lat: 37.7749, lng: -122.4194 },
  { name: 'Los Angeles', region: 'California', lat: 34.0522, lng: -118.2437 },
  { name: 'San Diego', region: 'California', lat: 32.7157, lng: -117.1611 },
  { name: 'Phoenix', region: 'Arizona', lat: 33.4484, lng: -112.074 },
  { name: 'Philadelphia', region: 'Pennsylvania', lat: 39.9526, lng: -75.1652 },
  { name: 'New York', region: 'New York', lat: 40.7128, lng: -74.006 },
  { name: 'Boston', region: 'Massachusetts', lat: 42.3601, lng: -71.0589 },
  { name: 'Washington', region: 'D.C.', lat: 38.9072, lng: -77.0369 },
];

export function matchCities(text: string): City[] {
  const q = text.trim().toLowerCase();
  if (!q) return CITIES;
  return CITIES.filter((c) => c.name.toLowerCase().startsWith(q) || c.region.toLowerCase().startsWith(q) || c.name.toLowerCase().includes(q));
}

/** The big city nearest a point, if one is within reach; names the area on the web preview, which has no geocoder. */
export function nearestCity(lat: number, lng: number, maxKm = 45): City | null {
  let best: City | null = null;
  let bestKm = maxKm;
  for (const c of CITIES) {
    const km = distanceKm({ lat, lng }, c);
    if (km <= bestKm) {
      best = c;
      bestKm = km;
    }
  }
  return best;
}

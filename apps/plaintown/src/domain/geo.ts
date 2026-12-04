import type { Camera, Region } from './types';

// Distances and map regions.

const R_KM = 6371;
const rad = (d: number) => (d * Math.PI) / 180;

export function distanceKm(a: { lat: number; lng: number }, b: { lat: number; lng: number }): number {
  const dLat = rad(b.lat - a.lat);
  const dLng = rad(b.lng - a.lng);
  const h = Math.sin(dLat / 2) ** 2 + Math.cos(rad(a.lat)) * Math.cos(rad(b.lat)) * Math.sin(dLng / 2) ** 2;
  return 2 * R_KM * Math.asin(Math.min(1, Math.sqrt(h)));
}

/** A region from a camera when the map has not said how much it shows: a phone-width view at that zoom. */
export function regionFromCamera(c: Camera, widthPx = 390, heightPx = 700): Region {
  const lngDelta = (360 / 2 ** c.zoom) * (widthPx / 256);
  const latDelta = lngDelta * (heightPx / widthPx) * Math.cos(rad(c.lat));
  return { lat: c.lat, lng: c.lng, latDelta, lngDelta };
}

/** The zoom at which a region of that width fills a phone-width map. */
export function zoomForLngDelta(lngDelta: number, widthPx = 390): number {
  return Math.log2((360 * widthPx) / (256 * Math.max(lngDelta, 1e-6)));
}

/** The radius (km) of a circle that covers the region, from its middle to a corner. Never less than 2 km. */
export function regionRadiusKm(r: Region): number {
  return Math.max(2, distanceKm({ lat: r.lat, lng: r.lng }, { lat: r.lat + r.latDelta / 2, lng: r.lng + r.lngDelta / 2 }));
}

export function inRegion(p: { lat: number; lng: number }, r: Region, pad = 0): boolean {
  const halfLat = (r.latDelta / 2) * (1 + pad);
  const halfLng = (r.lngDelta / 2) * (1 + pad);
  let dLng = Math.abs(p.lng - r.lng);
  if (dLng > 180) dLng = 360 - dLng;
  return Math.abs(p.lat - r.lat) <= halfLat && dLng <= halfLng;
}

/** True when the map has moved far enough from where events were last looked up that it is worth looking again. */
export function movedFar(searched: Region | null, now: Region): boolean {
  if (!searched) return true;
  const shift = distanceKm(searched, now);
  const zoomedOut = now.lngDelta > searched.lngDelta * 1.8;
  return zoomedOut || shift > regionRadiusKm(searched) * 0.6;
}

/** The biggest area the app will look up at once, so a whole-country view does not ask for thousands of events. */
export const MAX_SEARCH_RADIUS_KM = 60;

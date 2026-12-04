import type { NavApp } from './types';

// Links that open turn-by-turn directions in the person's map app.

export interface Destination {
  lat: number;
  lng: number;
  name: string;
  address?: string;
}

export interface NavLinks {
  /** Tried first; may need the app installed. */
  app: string;
  /** Opened in the browser when the app is not there. */
  web: string;
}

const enc = encodeURIComponent;

export function navLinks(to: Destination, app: Exclude<NavApp, 'ask'>): NavLinks {
  const ll = `${to.lat.toFixed(6)},${to.lng.toFixed(6)}`;
  switch (app) {
    case 'apple': {
      const url = `https://maps.apple.com/?daddr=${ll}&q=${enc(to.name || 'Event')}&dirflg=d`;
      return { app: url, web: url };
    }
    case 'google':
      return {
        app: `comgooglemaps://?daddr=${ll}&directionsmode=driving`,
        web: `https://www.google.com/maps/dir/?api=1&destination=${ll}&travelmode=driving`,
      };
    case 'waze':
      return { app: `waze://?ll=${ll}&navigate=yes`, web: `https://waze.com/ul?ll=${ll}&navigate=yes` };
  }
}

export const NAV_LABEL: Record<Exclude<NavApp, 'ask'>, string> = { apple: 'Apple Maps', google: 'Google Maps', waze: 'Waze' };

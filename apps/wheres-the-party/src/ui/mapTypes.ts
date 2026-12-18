import type { StyleProp, ViewStyle } from 'react-native';

import type { HeatCell } from '@/domain/heat';
import type { Area } from '@/domain/types';

// The stay map, whichever one draws it: Apple Maps on the iPhone
// (StayMap.tsx), Leaflet over OpenStreetMap on the web preview (StayMap.web.tsx).

export interface StayMapProps {
  center: { lat: number; lng: number; zoom: number };
  /** Editorial "popular areas", drawn as soft circles. */
  areas: Area[];
  /** Where other people plan to stay, drawn as soft overlapping circles. */
  cells: HeatCell[];
  /** Your own area, drawn as an outlined circle. */
  mine?: { lat: number; lng: number; radius: number } | null;
  /** When true, a tap on the map puts the middle of your area there. */
  picking: boolean;
  onPick: (lat: number, lng: number) => void;
  style?: StyleProp<ViewStyle>;
}

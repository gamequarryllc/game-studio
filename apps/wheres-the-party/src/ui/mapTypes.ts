import type { StyleProp, ViewStyle } from 'react-native';

import type { HeatCell } from '@/domain/heat';
import type { Area } from '@/domain/types';

// The stay map, whichever one draws it: Apple Maps on the iPhone
// (StayMap.tsx), Leaflet over OpenStreetMap on the web preview (StayMap.web.tsx).

export interface StayMapProps {
  center: { lat: number; lng: number; zoom: number };
  /** Editorial "popular areas", drawn as soft circles. */
  areas: Area[];
  /** Heat cells, drawn as shaded squares; yours is outlined. */
  cells: HeatCell[];
  /** When true, a tap on the map drops your pin there. */
  picking: boolean;
  onPick: (lat: number, lng: number) => void;
  style?: StyleProp<ViewStyle>;
}

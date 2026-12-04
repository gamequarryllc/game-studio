import type { StyleProp, ViewStyle } from 'react-native';

import type { Camera, Region } from '@/domain/types';

// What the map screen asks of a map, whichever one draws it: Apple Maps on
// the iPhone (EventMap.tsx), Leaflet over OpenStreetMap on the web preview
// (EventMap.web.tsx).

export interface MapPinSpec {
  id: string;
  lat: number;
  lng: number;
  /** The pin's ink. */
  color: string;
  /** SF Symbol for a single event's balloon. */
  symbol: string;
  /** More than one event here: the count is drawn on the pin. */
  count?: number;
  title: string;
}

export interface EventMapHandle {
  flyTo(camera: Camera): void;
}

export interface EventMapProps {
  pins: MapPinSpec[];
  /** Where the map starts. Read once. */
  initial: Camera;
  selectedId: string | null;
  showsUser: boolean;
  onPinPress: (id: string) => void;
  onMapPress: () => void;
  /** Told what is in view whenever the map comes to rest. */
  onRegion: (region: Region, camera: Camera) => void;
  style?: StyleProp<ViewStyle>;
}

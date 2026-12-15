import type { StyleProp, ViewStyle } from 'react-native';

// The home map, whichever one draws it: Apple Maps on the iPhone
// (DiscoverMap.tsx), Leaflet on the web preview (DiscoverMap.web.tsx).

export interface DiscoverMarker {
  id: string;
  lat: number;
  lng: number;
  /** Shown as a label pill; without it the place is a small dot. */
  label?: string;
  color: string;
  textColor: string;
}

export interface Camera {
  lat: number;
  lng: number;
  zoom: number;
}

export interface DiscoverMapHandle {
  flyTo(camera: Camera): void;
}

export interface DiscoverMapProps {
  markers: DiscoverMarker[];
  selectedId: string | null;
  initial: Camera;
  onMarkerPress: (id: string) => void;
  style?: StyleProp<ViewStyle>;
}

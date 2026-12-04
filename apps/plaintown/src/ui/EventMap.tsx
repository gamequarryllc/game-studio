import { AppleMaps } from 'expo-maps';
import { forwardRef, useImperativeHandle, useMemo, useRef, useState } from 'react';
import { Platform, Text, View } from 'react-native';

import { regionFromCamera } from '@/domain/geo';

import type { EventMapHandle, EventMapProps } from './mapTypes';
import { type, useTheme } from './theme';

// The iPhone's map is Apple Maps. A single event is a balloon in its kind's
// ink with its symbol; several close together are one balloon with the count.
// The web preview draws its own map: EventMap.web.tsx.

const UI = { compassEnabled: true, scaleBarEnabled: false, togglePitchEnabled: false, myLocationButtonEnabled: false } as const;

export const EventMap = forwardRef<EventMapHandle, EventMapProps>(function EventMap({ pins, initial, showsUser, onPinPress, onMapPress, onRegion, style }, ref) {
  const { c } = useTheme();
  const map = useRef<AppleMaps.MapView>(null);
  const [start] = useState(() => ({ coordinates: { latitude: initial.lat, longitude: initial.lng }, zoom: initial.zoom }));
  const rest = useRef<ReturnType<typeof setTimeout> | null>(null);

  useImperativeHandle(
    ref,
    () => ({
      flyTo(camera) {
        void map.current?.setCameraPosition({ coordinates: { latitude: camera.lat, longitude: camera.lng }, zoom: camera.zoom })?.catch(() => {});
      },
    }),
    [],
  );

  const markers = useMemo(
    () =>
      pins.map((p) =>
        p.count && p.count > 1
          ? { id: p.id, coordinates: { latitude: p.lat, longitude: p.lng }, title: p.title, monogram: p.count > 99 ? '99+' : String(p.count), tintColor: p.color }
          : { id: p.id, coordinates: { latitude: p.lat, longitude: p.lng }, title: p.title, systemImage: p.symbol, tintColor: p.color },
      ),
    [pins],
  );

  const properties = useMemo(
    () => ({
      mapType: AppleMaps.MapType.STANDARD,
      selectionEnabled: false,
      isTrafficEnabled: false,
      isMyLocationEnabled: showsUser,
      // Muted streets so the pins carry the colour. (The enum is not re-exported by expo-maps; this is its value.)
      emphasis: 'MUTED' as never,
    }),
    [showsUser],
  );

  if (Platform.OS !== 'ios') {
    return (
      <View style={[style, { alignItems: 'center', justifyContent: 'center', backgroundColor: c.sunk }]}>
        <Text style={[type.subhead, { color: c.ink2 }]}>The map needs an iPhone.</Text>
      </View>
    );
  }

  return (
    <AppleMaps.View
      ref={map}
      style={style}
      cameraPosition={start}
      markers={markers}
      properties={properties}
      uiSettings={UI}
      onMarkerClick={(marker) => {
        if (marker.id) onPinPress(marker.id);
      }}
      onMapClick={() => onMapPress()}
      onCameraMove={(e) => {
        const { latitude, longitude } = e.coordinates;
        if (typeof latitude !== 'number' || typeof longitude !== 'number' || !Number.isFinite(e.zoom)) return;
        const camera = { lat: latitude, lng: longitude, zoom: e.zoom };
        const region =
          e.latitudeDelta > 0 && e.longitudeDelta > 0 ? { lat: latitude, lng: longitude, latDelta: e.latitudeDelta, lngDelta: e.longitudeDelta } : regionFromCamera(camera);
        // The map reports every frame of a move; act once it has settled.
        if (rest.current) clearTimeout(rest.current);
        rest.current = setTimeout(() => onRegion(region, camera), 350);
      }}
    />
  );
});

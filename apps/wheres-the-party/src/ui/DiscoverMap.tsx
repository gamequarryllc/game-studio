import { AppleMaps } from 'expo-maps';
import { forwardRef, useImperativeHandle, useMemo, useRef, useState } from 'react';
import { Platform, Text, View } from 'react-native';

import type { DiscoverMapHandle, DiscoverMapProps } from './discoverTypes';
import { type, useTheme } from './theme';

// The home map on the iPhone: Apple Maps with muted streets. The top places
// for your dates are numbered pills in their heat colour; the rest are dots.
// The web preview draws its own (DiscoverMap.web.tsx).

export const DiscoverMap = forwardRef<DiscoverMapHandle, DiscoverMapProps>(function DiscoverMap({ markers, selectedId, initial, onMarkerPress, style }, ref) {
  const { c } = useTheme();
  const map = useRef<AppleMaps.MapView>(null);
  const [start] = useState(() => ({ coordinates: { latitude: initial.lat, longitude: initial.lng }, zoom: initial.zoom }));

  useImperativeHandle(ref, () => ({
    flyTo(camera) {
      void map.current?.setCameraPosition({ coordinates: { latitude: camera.lat, longitude: camera.lng }, zoom: camera.zoom })?.catch(() => {});
    },
  }));

  const annotations = useMemo(
    () =>
      markers
        .filter((m) => m.label)
        .map((m) => ({
          id: m.id,
          coordinates: { latitude: m.lat, longitude: m.lng },
          text: m.label,
          backgroundColor: m.id === selectedId ? c.ink : m.color,
          textColor: m.id === selectedId ? c.page : m.textColor,
        })),
    [markers, selectedId, c],
  );
  // Places outside the top few are small heat-coloured dots (circles, which
  // stay small, rather than Apple's balloon markers).
  const dots = useMemo(
    () => markers.filter((m) => !m.label).map((m) => ({ id: m.id, center: { latitude: m.lat, longitude: m.lng }, radius: 45000, color: `${m.color}D9`, lineColor: '#FFFFFF', lineWidth: 1.5 })),
    [markers],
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
      annotations={annotations}
      circles={dots}
      colorScheme={AppleMaps.MapColorScheme.AUTOMATIC}
      properties={{ mapType: AppleMaps.MapType.STANDARD, isTrafficEnabled: false, selectionEnabled: false, emphasis: 'MUTED' as never }}
      uiSettings={{ compassEnabled: false, scaleBarEnabled: false, togglePitchEnabled: false, myLocationButtonEnabled: false }}
      onAnnotationClick={(a) => a.id && onMarkerPress(a.id)}
    />
  );
});

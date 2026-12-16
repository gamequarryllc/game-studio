import { AppleMaps } from 'expo-maps';
import { useMemo, useState } from 'react';
import { Platform, Text, View } from 'react-native';

import type { StayMapProps } from './mapTypes';
import { type, useTheme } from './theme';

// Apple Maps on the iPhone. Popular areas are soft circles; heat cells are
// coral squares whose strength follows how many pins they hold; your own
// pin is a coral map pin. The web preview draws its own: StayMap.web.tsx.

function alpha(hex: string, a: number): string {
  const n = Math.round(Math.max(0, Math.min(1, a)) * 255)
    .toString(16)
    .padStart(2, '0');
  return `${hex}${n}`;
}

export function StayMap({ center, areas, cells, picking, onPick, style }: StayMapProps) {
  const { c } = useTheme();
  const [start] = useState(() => ({ coordinates: { latitude: center.lat, longitude: center.lng }, zoom: center.zoom }));

  const circles = useMemo(
    () =>
      areas.map((a, i) => ({
        id: `area-${i}`,
        center: { latitude: a.lat, longitude: a.lng },
        radius: a.radius,
        color: alpha(c.busy, 0.22),
        lineWidth: 0,
      })),
    [areas, c],
  );

  const polygons = useMemo(
    () =>
      cells.map((cell) => ({
        id: cell.cell,
        coordinates: cell.corners.map((p) => ({ latitude: p.lat, longitude: p.lng })),
        color: alpha(c.packed, 0.15 + 0.5 * cell.level),
        lineWidth: 0,
      })),
    [cells, c],
  );

  // Your own pin is a real map pin at the middle of your area.
  const markers = useMemo(
    () =>
      cells
        .filter((cell) => cell.mine)
        .map((cell) => ({
          id: 'mine',
          coordinates: {
            latitude: cell.corners.reduce((t, p) => t + p.lat, 0) / cell.corners.length,
            longitude: cell.corners.reduce((t, p) => t + p.lng, 0) / cell.corners.length,
          },
          tintColor: c.packed,
          systemImage: 'bed.double.fill',
        })),
    [cells, c],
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
      style={style}
      cameraPosition={start}
      circles={circles}
      polygons={polygons}
      markers={markers}
      colorScheme={AppleMaps.MapColorScheme.AUTOMATIC}
      properties={{ mapType: AppleMaps.MapType.STANDARD, isTrafficEnabled: false, selectionEnabled: false, emphasis: 'MUTED' as never }}
      uiSettings={{ compassEnabled: false, scaleBarEnabled: false, togglePitchEnabled: false, myLocationButtonEnabled: false }}
      onMapClick={(e) => {
        const { latitude, longitude } = e.coordinates;
        if (picking && typeof latitude === 'number' && typeof longitude === 'number') onPick(latitude, longitude);
      }}
    />
  );
}

import { AppleMaps } from 'expo-maps';
import { useMemo, useState } from 'react';
import { Platform, Text, View } from 'react-native';

import type { StayMapProps } from './mapTypes';
import { type, useTheme } from './theme';

// Apple Maps on the iPhone. Popular areas are soft circles; heat cells are
// coral squares whose strength follows how many pins they hold; your own
// cell has a navy outline. The web preview draws its own: StayMap.web.tsx.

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
        color: alpha(c.busy, 0.18),
        lineColor: alpha(c.busy, 0.7),
        lineWidth: 1,
      })),
    [areas, c],
  );

  const polygons = useMemo(
    () =>
      cells.map((cell) => ({
        id: cell.cell,
        coordinates: cell.corners.map((p) => ({ latitude: p.lat, longitude: p.lng })),
        color: alpha(c.packed, 0.15 + 0.5 * cell.level),
        lineColor: cell.mine ? c.ink : alpha(c.packed, 0.8),
        lineWidth: cell.mine ? 2.5 : 0.5,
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

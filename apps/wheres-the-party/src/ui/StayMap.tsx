import { AppleMaps } from 'expo-maps';
import { useMemo, useState } from 'react';
import { Platform, Text, View } from 'react-native';

import type { StayMapProps } from './mapTypes';
import { type, useTheme } from './theme';

// Apple Maps on the iPhone. Everything is a circle: popular areas, where
// people plan to stay (blending into a heat map), and your own area. The web preview draws its own: StayMap.web.tsx.

function alpha(hex: string, a: number): string {
  const n = Math.round(Math.max(0, Math.min(1, a)) * 255)
    .toString(16)
    .padStart(2, '0');
  return `${hex}${n}`;
}

// Each busy spot is five faint rings, so overlapping spots fade into a heat map.
const HEAT_RINGS = [800, 620, 450, 290, 140];

function ring(lat: number, lng: number, radius: number) {
  const dLat = radius / 111320;
  const dLng = radius / (111320 * Math.cos((lat * Math.PI) / 180));
  return Array.from({ length: 65 }, (_, i) => {
    const a = (i / 64) * 2 * Math.PI;
    return { latitude: lat + dLat * Math.sin(a), longitude: lng + dLng * Math.cos(a) };
  });
}

export function StayMap({ center, areas, cells, mine, picking, onPick, style }: StayMapProps) {
  const { c } = useTheme();
  const [start] = useState(() => ({ coordinates: { latitude: center.lat, longitude: center.lng }, zoom: center.zoom }));

  // Popular areas in amber; everyone's planned stays as soft coral circles
  // that pile up into a heat map; your own area outlined on top.
  const circles = useMemo(
    () => [
      ...areas.map((a, i) => ({
        id: `area-${i}`,
        center: { latitude: a.lat, longitude: a.lng },
        radius: a.radius,
        color: alpha(c.busy, 0.2),
        lineWidth: 0,
      })),
      // Smallest rings first: Apple Maps gives a tap to the first circle it
      // lands in, so a tap on a glow goes to the nearest spot's middle.
      ...[...HEAT_RINGS].reverse().flatMap((radius, i) =>
        cells
          .filter((cell) => !cell.mine)
          .map((cell) => ({
            id: `${cell.cell}-${i}`,
            center: { latitude: cell.center.lat, longitude: cell.center.lng },
            radius,
            color: alpha(c.packed, 0.025 + 0.06 * cell.level),
            lineWidth: 0,
          })),
      ),
    ],
    [areas, cells, c],
  );

  // Your own circle is drawn as an outline (a line), so it doesn't swallow taps.
  const polylines = useMemo(
    () => (mine ? [{ id: 'mine', coordinates: ring(mine.lat, mine.lng, mine.radius), color: c.packed, width: 3 }] : []),
    [mine, c],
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
      polylines={polylines}
      colorScheme={AppleMaps.MapColorScheme.AUTOMATIC}
      properties={{ mapType: AppleMaps.MapType.STANDARD, isTrafficEnabled: false, selectionEnabled: false, emphasis: 'MUTED' as never }}
      uiSettings={{ compassEnabled: false, scaleBarEnabled: false, togglePitchEnabled: false, myLocationButtonEnabled: false }}
      // A tap inside a drawn circle comes back as a circle click with only the
      // circle's middle, so a tap on a glow or a popular area puts your spot
      // there. Your own circle is only an outline, so taps inside it are
      // ordinary map taps and move it exactly.
      onCircleClick={(e) => {
        const { latitude, longitude } = e.center ?? {};
        if (picking && typeof latitude === 'number' && typeof longitude === 'number') onPick(latitude, longitude);
      }}
      onMapClick={(e) => {
        const { latitude, longitude } = e.coordinates;
        if (picking && typeof latitude === 'number' && typeof longitude === 'number') onPick(latitude, longitude);
      }}
    />
  );
}

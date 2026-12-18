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
      ...cells
        .filter((cell) => !cell.mine)
        .flatMap((cell) =>
          HEAT_RINGS.map((radius, i) => ({
            id: `${cell.cell}-${i}`,
            center: { latitude: cell.center.lat, longitude: cell.center.lng },
            radius,
            color: alpha(c.packed, 0.025 + 0.06 * cell.level),
            lineWidth: 0,
          })),
        ),
      ...(mine
        ? [
            {
              id: 'mine',
              center: { latitude: mine.lat, longitude: mine.lng },
              radius: mine.radius,
              color: alpha(c.packed, 0.22),
              lineColor: c.packed,
              lineWidth: 2.5,
            },
          ]
        : []),
    ],
    [areas, cells, mine, c],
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

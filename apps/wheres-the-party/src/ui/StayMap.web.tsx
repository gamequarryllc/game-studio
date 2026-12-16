import 'leaflet/dist/leaflet.css';

import L from 'leaflet';
import { useEffect, useRef } from 'react';
import { View } from 'react-native';

import type { StayMapProps } from './mapTypes';
import { useTheme } from './theme';

// The web preview's stay map: Leaflet over OpenStreetMap's tiles, credited as
// their licence asks. The iPhone uses Apple Maps (StayMap.tsx).

if (typeof document !== 'undefined' && !document.getElementById('wtp-map-style')) {
  const tag = document.createElement('style');
  tag.id = 'wtp-map-style';
  tag.textContent = `
    .leaflet-tile-pane { filter: saturate(0.5) contrast(0.95) brightness(1.03); }
    .wtp-dark .leaflet-tile-pane { filter: invert(0.92) hue-rotate(180deg) saturate(0.4) brightness(0.85) contrast(0.9); }
    .wtp-dark.leaflet-container { background: #0D1426; }
    .wtp-picking.leaflet-container { cursor: crosshair; }
    .leaflet-control-attribution { font-size: 9px; opacity: 0.75; }
  `;
  document.head.appendChild(tag);
}

export function StayMap({ center, areas, cells, picking, onPick, style }: StayMapProps) {
  const { c, dark } = useTheme();
  const host = useRef<unknown>(null);
  const map = useRef<L.Map | null>(null);
  const layer = useRef<L.LayerGroup | null>(null);
  const handlers = useRef({ onPick, picking });
  useEffect(() => {
    handlers.current = { onPick, picking };
  }, [onPick, picking]);

  useEffect(() => {
    const el = host.current as unknown as HTMLElement | null;
    if (!el || map.current) return;
    const m = L.map(el, { zoomControl: false, attributionControl: true }).setView([center.lat, center.lng], center.zoom);
    L.tileLayer('https://tile.openstreetmap.org/{z}/{x}/{y}.png', { maxZoom: 19, attribution: '&copy; OpenStreetMap contributors' }).addTo(m);
    m.attributionControl.setPrefix(false);
    layer.current = L.layerGroup().addTo(m);
    m.on('click', (e: L.LeafletMouseEvent) => {
      if (handlers.current.picking) handlers.current.onPick(e.latlng.lat, e.latlng.lng);
    });
    const watcher = typeof ResizeObserver !== 'undefined' ? new ResizeObserver(() => m.invalidateSize()) : null;
    watcher?.observe(el);
    map.current = m;
    (window as unknown as { __stayMap?: L.Map }).__stayMap = m;
    setTimeout(() => m.invalidateSize(), 50);
    return () => {
      watcher?.disconnect();
      m.remove();
      map.current = null;
    };
    // The starting view is read once.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    const g = layer.current;
    if (!g) return;
    g.clearLayers();
    for (const a of areas) {
      g.addLayer(L.circle([a.lat, a.lng], { radius: a.radius, stroke: false, fillColor: c.busy, fillOpacity: 0.22, interactive: false }));
    }
    for (const cell of cells) {
      const latlngs = cell.corners.map((p) => [p.lat, p.lng] as [number, number]);
      g.addLayer(
        L.polygon(latlngs, {
          stroke: false,
          fillColor: c.packed,
          fillOpacity: 0.15 + 0.5 * cell.level,
          interactive: false,
        }),
      );
      if (cell.mine) {
        const lat = cell.corners.reduce((t, p) => t + p.lat, 0) / cell.corners.length;
        const lng = cell.corners.reduce((t, p) => t + p.lng, 0) / cell.corners.length;
        g.addLayer(L.circleMarker([lat, lng], { radius: 9, color: '#FFFFFF', weight: 3, fillColor: c.packed, fillOpacity: 1, interactive: false }));
      }
    }
  }, [areas, cells, c]);

  useEffect(() => {
    const el = host.current as unknown as HTMLElement | null;
    el?.classList.toggle('wtp-dark', dark);
    el?.classList.toggle('wtp-picking', picking);
  }, [dark, picking]);

  return <View ref={host as never} style={style} testID="stay-map" />;
}

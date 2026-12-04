import 'leaflet/dist/leaflet.css';

import L from 'leaflet';
import { forwardRef, useEffect, useImperativeHandle, useRef } from 'react';
import { View } from 'react-native';

import type { EventMapHandle, EventMapProps } from './mapTypes';
import { useTheme } from './theme';

// The web preview's map: Leaflet over OpenStreetMap's own tiles, credited in
// the corner as their licence asks. The iPhone uses Apple Maps (EventMap.tsx).

// Pins here are a plain balloon with a dot: the symbol font cannot be drawn inside Leaflet's HTML.
// Muted streets by day so the pins carry the colour; the same streets turned to night after dark.
if (typeof document !== 'undefined' && !document.getElementById('pt-map-style')) {
  const tag = document.createElement('style');
  tag.id = 'pt-map-style';
  tag.textContent = `
    .leaflet-tile-pane { filter: saturate(0.45) contrast(0.95) brightness(1.02); }
    .pt-dark .leaflet-tile-pane { filter: invert(0.92) hue-rotate(180deg) saturate(0.4) brightness(0.85) contrast(0.9); }
    .pt-dark.leaflet-container { background: #0F1114; }
    .pt-pin { background: none; border: none; }
    .leaflet-container { font-family: -apple-system, system-ui, sans-serif; }
    /* The credit sits just above the folded listing, clear of the tab bar. */
    .leaflet-bottom.leaflet-right { bottom: 156px; }
    .leaflet-control-attribution { font-size: 9px; opacity: 0.75; background: transparent !important; }
  `;
  document.head.appendChild(tag);
}

/** Dark text on a light pin, white on a dark one, so a group's count can always be read. */
function textOn(hex: string): string {
  const n = parseInt(hex.replace('#', '').slice(0, 6), 16);
  if (!Number.isFinite(n)) return '#fff';
  const lum = (0.299 * ((n >> 16) & 255) + 0.587 * ((n >> 8) & 255) + 0.114 * (n & 255)) / 255;
  return lum > 0.6 ? '#141519' : '#fff';
}

function pinHtml(color: string, count: number | undefined, selected: boolean, dark: boolean): string {
  const ring = dark ? '#0F1114' : '#FFFFFF';
  if (count && count > 1) {
    const size = count > 9 ? 34 : 30;
    return `<div style="width:${size}px;height:${size}px;border-radius:50%;background:${color};border:2.5px solid ${ring};box-shadow:0 1px 4px rgba(0,0,0,.35);display:flex;align-items:center;justify-content:center;color:${textOn(color)};font:700 14px/1 -apple-system,system-ui,sans-serif;${selected ? 'transform:scale(1.15);' : ''}">${count > 99 ? '99+' : count}</div>`;
  }
  const s = selected ? 1.18 : 1;
  return `<div style="transform:scale(${s});transform-origin:50% 100%;width:30px;height:38px;position:relative">
    <div style="position:absolute;left:0;top:0;width:30px;height:30px;border-radius:50% 50% 50% 0;transform:rotate(-45deg);background:${color};border:2.5px solid ${ring};box-shadow:-1px 1px 4px rgba(0,0,0,.35);box-sizing:border-box"></div>
    <div style="position:absolute;left:10px;top:10px;width:10px;height:10px;border-radius:50%;background:${ring}"></div>
  </div>`;
}

export const EventMap = forwardRef<EventMapHandle, EventMapProps>(function EventMap({ pins, initial, selectedId, onPinPress, onMapPress, onRegion, style }, ref) {
  const { dark } = useTheme();
  const host = useRef<unknown>(null);
  const map = useRef<L.Map | null>(null);
  const layer = useRef<L.LayerGroup | null>(null);
  const handlers = useRef({ onPinPress, onMapPress, onRegion });
  handlers.current = { onPinPress, onMapPress, onRegion };

  useImperativeHandle(ref, () => ({
    flyTo(camera) {
      const m = map.current;
      if (!m || ![camera.lat, camera.lng, camera.zoom].every(Number.isFinite)) return;
      const box = m.getContainer();
      // A hidden map (another tab is showing) has no size to animate in: jump instead.
      if (box.clientWidth > 0 && box.clientHeight > 0) m.flyTo([camera.lat, camera.lng], camera.zoom, { duration: 0.6 });
      else m.setView([camera.lat, camera.lng], camera.zoom, { animate: false });
    },
  }));

  useEffect(() => {
    const el = host.current as unknown as HTMLElement | null;
    if (!el || map.current) return;
    const m = L.map(el, { zoomControl: false, attributionControl: true }).setView([initial.lat, initial.lng], initial.zoom);
    L.tileLayer('https://tile.openstreetmap.org/{z}/{x}/{y}.png', {
      maxZoom: 19,
      attribution: '&copy; OpenStreetMap contributors',
    }).addTo(m);
    m.attributionControl.setPrefix(false);
    layer.current = L.layerGroup().addTo(m);
    const report = () => {
      if (el.clientWidth === 0 || el.clientHeight === 0) return;
      const b = m.getBounds();
      const c = m.getCenter();
      handlers.current.onRegion({ lat: c.lat, lng: c.lng, latDelta: b.getNorth() - b.getSouth(), lngDelta: b.getEast() - b.getWest() }, { lat: c.lat, lng: c.lng, zoom: m.getZoom() });
    };
    m.on('moveend', report);
    m.on('resize', report);
    // The box can change size after the first layout (tab bar, phone frame): keep Leaflet's idea of it current.
    const watcher =
      typeof ResizeObserver !== 'undefined'
        ? new ResizeObserver(() => {
            if (el.clientWidth > 0 && el.clientHeight > 0) {
              m.invalidateSize();
              // It may have been moved while hidden, when nothing could be reported.
              report();
            }
          })
        : null;
    watcher?.observe(el);
    m.on('click', () => handlers.current.onMapPress());
    map.current = m;
    // The browser run reads the map's position from here.
    (window as unknown as { __plaintownMap?: L.Map }).__plaintownMap = m;
    // Leaflet measures its box once; give the layout a moment to settle first.
    setTimeout(() => {
      m.invalidateSize();
      report();
    }, 50);
    return () => {
      watcher?.disconnect();
      m.remove();
      map.current = null;
    };
    // The starting camera is read once.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    const g = layer.current;
    if (!g) return;
    g.clearLayers();
    for (const p of pins) {
      const selected = p.id === selectedId;
      const icon = L.divIcon({
        html: pinHtml(p.color, p.count, selected, dark),
        className: 'pt-pin',
        iconSize: p.count && p.count > 1 ? [34, 34] : [30, 38],
        iconAnchor: p.count && p.count > 1 ? [17, 17] : [15, 38],
      });
      const marker = L.marker([p.lat, p.lng], { icon, title: p.title, zIndexOffset: selected ? 1000 : 0, keyboard: true });
      marker.on('click', (ev) => {
        L.DomEvent.stopPropagation(ev);
        handlers.current.onPinPress(p.id);
      });
      g.addLayer(marker);
    }
  }, [pins, selectedId, dark]);

  useEffect(() => {
    const el = host.current as unknown as HTMLElement | null;
    el?.classList.toggle('pt-dark', dark);
  }, [dark]);

  return <View ref={host as never} style={style} testID="event-map" />;
});

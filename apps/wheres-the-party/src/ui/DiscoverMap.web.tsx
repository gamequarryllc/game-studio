import 'leaflet/dist/leaflet.css';

import L from 'leaflet';
import { forwardRef, useEffect, useImperativeHandle, useRef } from 'react';
import { View } from 'react-native';

import type { DiscoverMapHandle, DiscoverMapProps } from './discoverTypes';
import { useTheme } from './theme';

// The web preview's home map: Leaflet over CARTO's light and dark basemaps
// (OpenStreetMap data), as close as the web gets to Apple's muted map.

if (typeof document !== 'undefined' && !document.getElementById('wtp-discover-style')) {
  const tag = document.createElement('style');
  tag.id = 'wtp-discover-style';
  tag.textContent = `
    .wtp-label { background: none; border: none; }
    .wtp-pill { display: inline-flex; align-items: center; justify-content: center; min-width: 14px; white-space: nowrap; padding: 5px 8px; border-radius: 999px; border: 2px solid #fff;
      font: 700 12.5px/1 -apple-system, system-ui, sans-serif; box-shadow: 0 1px 2px rgba(0,0,0,.18), 0 4px 12px rgba(0,0,0,.14);
      transform: translate(-50%, -50%); transition: transform .15s ease; }
    .wtp-pill.on { transform: translate(-50%, -50%) scale(1.12); }
    .wtp-dot { width: 10px; height: 10px; border-radius: 50%; border: 2px solid #fff; box-shadow: 0 1px 3px rgba(0,0,0,.3); transform: translate(-50%, -50%); }
    .leaflet-control-attribution { font-size: 9px; opacity: 0.7; }
    .leaflet-container { font-family: -apple-system, system-ui, sans-serif; }
  `;
  document.head.appendChild(tag);
}

const TILES = {
  light: 'https://{s}.basemaps.cartocdn.com/light_all/{z}/{x}/{y}{r}.png',
  dark: 'https://{s}.basemaps.cartocdn.com/dark_all/{z}/{x}/{y}{r}.png',
};

function escape(text: string): string {
  return text.replace(/[&<>"]/g, (ch) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[ch] ?? ch);
}

export const DiscoverMap = forwardRef<DiscoverMapHandle, DiscoverMapProps>(function DiscoverMap({ markers, selectedId, initial, onMarkerPress, style }, ref) {
  const { c, dark } = useTheme();
  const host = useRef<unknown>(null);
  const map = useRef<L.Map | null>(null);
  const tiles = useRef<L.TileLayer | null>(null);
  const layer = useRef<L.LayerGroup | null>(null);
  const press = useRef(onMarkerPress);
  useEffect(() => {
    press.current = onMarkerPress;
  }, [onMarkerPress]);

  useImperativeHandle(ref, () => ({
    flyTo(camera) {
      map.current?.flyTo([camera.lat, camera.lng], camera.zoom, { duration: 0.7 });
    },
  }));

  useEffect(() => {
    const el = host.current as unknown as HTMLElement | null;
    if (!el || map.current) return;
    const m = L.map(el, { zoomControl: false, attributionControl: true, zoomSnap: 0.25 }).setView([initial.lat, initial.lng], initial.zoom);
    m.attributionControl.setPrefix(false);
    layer.current = L.layerGroup().addTo(m);
    const watcher = typeof ResizeObserver !== 'undefined' ? new ResizeObserver(() => m.invalidateSize()) : null;
    watcher?.observe(el);
    map.current = m;
    (window as unknown as { __discoverMap?: L.Map }).__discoverMap = m;
    setTimeout(() => m.invalidateSize(), 50);
    return () => {
      watcher?.disconnect();
      m.remove();
      map.current = null;
      tiles.current = null;
    };
    // The starting camera is read once.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    const m = map.current;
    if (!m) return;
    tiles.current?.remove();
    tiles.current = L.tileLayer(dark ? TILES.dark : TILES.light, {
      maxZoom: 19,
      subdomains: 'abcd',
      attribution: '&copy; OpenStreetMap contributors &copy; CARTO',
    }).addTo(m);
  }, [dark]);

  useEffect(() => {
    const g = layer.current;
    if (!g) return;
    g.clearLayers();
    // Dots first, then pills, then the chosen pill on top.
    const ordered = [...markers].sort((a, b) => Number(!!a.label) - Number(!!b.label) || Number(a.id === selectedId) - Number(b.id === selectedId));
    for (const mk of ordered) {
      const on = mk.id === selectedId;
      const html = mk.label
        ? `<div class="wtp-pill${on ? ' on' : ''}" data-testid="pin-${mk.id}" style="background:${on ? c.ink : mk.color};color:${on ? c.page : mk.textColor}">${escape(mk.label)}</div>`
        : `<div class="wtp-dot" data-testid="pin-${mk.id}" style="background:${mk.color}"></div>`;
      const marker = L.marker([mk.lat, mk.lng], { icon: L.divIcon({ html, className: 'wtp-label', iconSize: [0, 0] }), zIndexOffset: on ? 2000 : mk.label ? 1000 - markers.indexOf(mk) : 0, keyboard: true, title: mk.label ?? '' });
      marker.on('click', () => press.current(mk.id));
      g.addLayer(marker);
    }
  }, [markers, selectedId, c]);

  return <View ref={host as never} style={style} testID="discover-map" />;
});

import type { Camera } from '@/domain/types';

// Another screen asking the map to go somewhere (a city picked in Find).

let pending: Camera | null = null;
const listeners = new Set<(c: Camera) => void>();

export function requestFly(camera: Camera): void {
  pending = camera;
  listeners.forEach((l) => l(camera));
}

/** Takes a request made while the map was not listening. */
export function takePending(): Camera | null {
  const p = pending;
  pending = null;
  return p;
}

export function onFly(l: (c: Camera) => void): () => void {
  listeners.add(l);
  return () => listeners.delete(l);
}

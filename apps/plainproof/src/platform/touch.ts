// Where the last tap was, so a share sheet on an iPad (or the iPhone Duo open) can point at the button that opened
// it. Popovers need a place to point from; without one they sit at the bottom middle of the screen.

let last: { x: number; y: number; at: number } | null = null;

export function rememberTouch(x: number, y: number, now = Date.now()): void {
  last = { x, y, at: now };
}

/** A small box around the last tap, if it was in the last few seconds (exporting can take a moment). */
export function touchAnchor(now = Date.now()): { x: number; y: number; width: number; height: number } | undefined {
  if (!last || now - last.at > 15_000) return undefined;
  return { x: last.x - 22, y: last.y - 22, width: 44, height: 44 };
}

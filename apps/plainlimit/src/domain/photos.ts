// The person's own photos, shown full screen before more time is earned on an
// empty battery: the outdoors, people, things to do instead. The owner,
// 2026-11-29: they should make you ask "do I really need my phone?". iOS's
// own lock screen takes one small symbol and words only, so the photos are on
// Plainlimit's own unlock screen (src/app/puzzle.tsx). The files stay on the
// phone (src/platform/photos.ts); settings keep their names.

/** The most photos kept. */
export const PHOTO_MOST = 6;

/** The saved list read back: names only, each once, at most `PHOTO_MOST`. */
export function repairPhotos(raw: unknown): string[] {
  if (!Array.isArray(raw)) return [];
  const out: string[] = [];
  for (const item of raw) {
    if (typeof item === 'string' && item.length > 0 && item.length < 2048 && !out.includes(item)) out.push(item);
  }
  return out.slice(0, PHOTO_MOST);
}

/** The list with new photos added at the end, while there is room. */
export function withPhotos(photos: readonly string[], added: readonly string[]): string[] {
  return repairPhotos([...photos, ...added]);
}

/** Which photo to show for an unlock: they take turns, one per unlock, so the same one isn't shown every time. */
export function photoFor(photos: readonly string[], turn: number): string | null {
  if (photos.length === 0) return null;
  const at = ((Math.floor(turn) % photos.length) + photos.length) % photos.length;
  return photos[at];
}

/** The words over the photo: a question, and what the next minutes could be. */
export function photoWords(minutes: number): { title: string; line: string } {
  return { title: 'Do you really need it?', line: `This could be your next ${minutes} minutes.` };
}

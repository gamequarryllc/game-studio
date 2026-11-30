// A tag, a way to unlock (ways.ts; Pro): the owner asked on 2026-11-30 for an
// "NFC tag", a physical thing to walk to. Any plain NFC sticker or card works.
// It is paired once in Settings, by reading its serial number, and from then
// on more time takes holding the iPhone against that very tag. The tag is
// only read, never written to, and its number stays on the phone.
//
// Nothing grows here: a scan is a scan. The friction is the walk, so the tag
// belongs somewhere away from where the phone is used. What an unlock gives
// still shrinks (`unlockMinutes` in ways.ts).

/** A scan is one scan, however many times time was earned. */
export function scansFor(): number {
  return 1;
}

/**
 * A tag's serial number as it is kept: capital hex digits, 4 to 10 bytes
 * (plain stickers have 7). Anything else is no tag at all.
 */
export function cleanTagId(value: unknown): string | null {
  if (typeof value !== 'string') return null;
  const hex = value.replace(/[\s:-]/g, '').toUpperCase();
  return /^(?:[0-9A-F]{2}){4,10}$/.test(hex) ? hex : null;
}

/** Whether a scanned tag is the paired one. */
export function sameTag(scanned: unknown, paired: unknown): boolean {
  const a = cleanTagId(scanned);
  return a !== null && a === cleanTagId(paired);
}

/** The end of a tag's number, to tell one tag from another on the screen: "D4E5F6". */
export function tagShort(id: string): string {
  return (cleanTagId(id) ?? '').slice(-6);
}

/** What pairing makes of two scans of a tag, one after the other. */
export type PairCheck = 'same' | 'different';

/**
 * A tag is paired only when it reads the same twice. Bank cards, transit
 * cards and phones give a new number at every scan: paired from one reading,
 * such a tag would never open anything again.
 */
export function pairCheck(first: unknown, second: unknown): PairCheck {
  return sameTag(first, second) ? 'same' : 'different';
}

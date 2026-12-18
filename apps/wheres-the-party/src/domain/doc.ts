import type { Doc, Intent, IntentLevel } from './types';

// The phone's own record: the 18+ answer, saved destinations, and this
// person's intents and pins. Nothing here identifies anyone.

export function emptyDoc(): Doc {
  return { version: 1, adult: false, saved: [], intents: {} };
}

export function intentKey(destinationId: string, weekStart: string): string {
  return `${destinationId}|${weekStart}`;
}

export function parseDocText(text: string): Doc {
  const raw = JSON.parse(text) as Partial<Doc>;
  if (!raw || typeof raw !== 'object' || raw.version !== 1) throw new Error('Unknown file');
  const doc = emptyDoc();
  doc.adult = raw.adult === true;
  if (raw.remindersOff === true) doc.remindersOff = true;
  if (raw.sample === true) doc.sample = true;
  doc.saved = Array.isArray(raw.saved) ? raw.saved.filter((s): s is string => typeof s === 'string') : [];
  for (const [key, value] of Object.entries(raw.intents ?? {})) {
    if (!value || !['interested', 'planning', 'going'].includes(value.level)) continue;
    doc.intents[key] = {
      level: value.level,
      updatedAt: Number(value.updatedAt) || 0,
      ...(typeof value.cell === 'string' ? { cell: value.cell } : {}),
    };
  }
  return doc;
}

export function serializeDoc(doc: Doc): string {
  return JSON.stringify(doc);
}

export function toggleSaved(doc: Doc, id: string): Doc {
  const saved = doc.saved.includes(id) ? doc.saved.filter((s) => s !== id) : [...doc.saved, id];
  return { ...doc, saved };
}

/** Tapping the level you already have takes your intent back, pin and all. */
export function setLevel(doc: Doc, key: string, level: IntentLevel, now: number): Doc {
  const current = doc.intents[key];
  const intents = { ...doc.intents };
  if (current?.level === level) delete intents[key];
  else intents[key] = { ...current, level, updatedAt: now };
  return { ...doc, intents };
}

/** Your area needs an intent; marking one makes you "interested" if you were nothing yet. */
export function setPin(doc: Doc, key: string, cell: string | undefined, now: number): Doc {
  const current: Intent = doc.intents[key] ?? { level: 'interested', updatedAt: now };
  const next: Intent = { level: current.level, updatedAt: now };
  if (cell) next.cell = cell;
  return { ...doc, intents: { ...doc.intents, [key]: next } };
}

export function removeIntent(doc: Doc, key: string): Doc {
  const intents = { ...doc.intents };
  delete intents[key];
  return { ...doc, intents };
}

export function setRemindersOff(doc: Doc, off: boolean): Doc {
  const next = { ...doc };
  if (off) next.remindersOff = true;
  else delete next.remindersOff;
  return next;
}

export function setSample(doc: Doc, on: boolean): Doc {
  const next = { ...doc };
  if (on) next.sample = true;
  else delete next.sample;
  return next;
}

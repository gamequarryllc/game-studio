import { releaseToShow, type Release } from '@/domain/whatsNew';
import { readText, writeText } from '@/platform/files';
import { appVersion } from '@/state/operations';

// Which version's notes this phone has already been shown. Kept in its own
// small file, apart from the inventory, so a backup or restore never changes it.

const FILE = 'whats-new.json';

async function readSeen(): Promise<string | null> {
  try {
    const saved = JSON.parse((await readText(FILE)) ?? '{}') as { seen?: unknown };
    return typeof saved.seen === 'string' ? saved.seen : null;
  } catch {
    return null;
  }
}

function writeSeen(version: string): void {
  void writeText(FILE, JSON.stringify({ seen: version })).catch(() => {});
}

/**
 * Called once at launch, when the inventory has loaded. Returns the release to show, and records it as seen
 * so it is shown only once. A fresh install is recorded as up to date, so it never sees notes for the version
 * it started on.
 */
export async function takeWhatsNew(freshInstall: boolean): Promise<Release | null> {
  const current = appVersion();
  const seen = await readSeen();
  const release = releaseToShow(seen, current, freshInstall);
  if (seen !== current) writeSeen(current);
  return release;
}

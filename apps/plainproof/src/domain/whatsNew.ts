// What changed in each version, shown once to people who update. A fresh
// install never sees it: everything is new to them, and the welcome screen
// already says what the app does.
//
// It is shown only then: there is no way back to it from Settings.
//
// Keep each note to a short title and one short line. The picture beside it
// (see ui/WhatsNewArt) shows the change better than more words would.

export type NoteArt = 'tabs' | 'totals' | 'add' | 'report' | 'settings' | 'rooms';

export interface Note {
  art: NoteArt;
  title: string;
  body: string;
}

export interface Release {
  version: string;
  notes: Note[];
}

/** Newest first. Add a release here when an update has something worth showing. */
export const RELEASES: Release[] = [
  {
    version: '1.0.3',
    notes: [
      { art: 'tabs', title: 'Three tabs', body: 'Rooms, Report and Settings. Search every item from Rooms.' },
      { art: 'totals', title: 'Room totals', body: 'Each room’s tab shows its total value.' },
      { art: 'add', title: 'Add an item, right away', body: 'The button is always on the Rooms screen.' },
      { art: 'report', title: 'One complete report', body: 'A few quick questions, then export. Everything is in it.' },
      { art: 'settings', title: 'Tidier Settings', body: 'Backups now live in Settings.' },
      { art: 'rooms', title: 'Pick rooms for a new place', body: 'Choose its rooms when you add it.' },
    ],
  },
];

/** Compares "1.0.3"-style versions. Missing parts count as 0. */
export function compareVersions(a: string, b: string): number {
  const pa = a.split('.').map((n) => parseInt(n, 10) || 0);
  const pb = b.split('.').map((n) => parseInt(n, 10) || 0);
  for (let i = 0; i < Math.max(pa.length, pb.length); i++) {
    const d = (pa[i] ?? 0) - (pb[i] ?? 0);
    if (d !== 0) return d < 0 ? -1 : 1;
  }
  return 0;
}

/**
 * The release to show at launch, or null.
 * - `seen`: the version whose notes were last shown, or null if never (older versions kept no record).
 * - `freshInstall`: nothing has been set up yet, so this is a new person, not an update.
 * Only the newest release since `seen` is shown, so someone who skipped versions sees one screen.
 */
export function releaseToShow(seen: string | null, current: string, freshInstall: boolean, releases: Release[] = RELEASES): Release | null {
  if (freshInstall) return null;
  return (
    releases.find(
      (r) => r.notes.length > 0 && compareVersions(r.version, current) <= 0 && (seen === null || compareVersions(r.version, seen) > 0),
    ) ?? null
  );
}

/** The notes for the version in use. */
export function releaseFor(current: string, releases: Release[] = RELEASES): Release | null {
  return releases.find((r) => r.notes.length > 0 && compareVersions(r.version, current) <= 0) ?? null;
}

import Constants from 'expo-constants';

import { markBackup, markEmailed, markReport } from '@/domain/actions';
import { backupFileName, createBackupReader, writeBackup, type BackupResult, type ChunkSink } from '@/domain/backup';
import { buildCsv } from '@/domain/csv';
import { emptyDoc } from '@/domain/doc';
import { libraryFileNames, libraryOf, libraryPhotoIds, mapDocs, removePlace, totalItems, totalRooms } from '@/domain/library';
import { buildReportHtml, inventoryReference, reportFileName, reportPhotoIds, reportTitle } from '@/domain/report';
import { displayDateTime, displayTime } from '@/domain/dates';
import { formatMoney } from '@/domain/money';
import { homeSummary, plural } from '@/domain/selectors';
import { heavyHome, sampleHome } from '@/domain/sample';
import type { Doc, Id } from '@/domain/types';
import { beginAttachmentRestore, deleteAttachments, readAttachment, removeOrphanAttachments } from '@/platform/attachments';
import { cancelReport, createBackupSink, deliverReport, emailReport, type MailOutcome, pickBackupFile, prepareReport, shareTextFile } from '@/platform/exporter';
import { beginPhotoRestore, deletePhotos, readPhotoBase64, readPhotoBytes, removeOrphanPhotos } from '@/platform/photos';

import { store } from './store';

// The jobs that touch both the document and the phone's files.

export function appVersion(): string {
  return Constants.expoConfig?.version ?? '0';
}

/** Reads the photos a report needs, as data: URIs. */
async function reportPhotos(doc: Doc): Promise<Record<string, string>> {
  const wanted = reportPhotoIds(doc);
  const photoData: Record<string, string> = {};
  for (const id of wanted.thumbs) {
    const b64 = await readPhotoBase64(id, 'thumb');
    if (b64) photoData[id] = `data:image/jpeg;base64,${b64}`;
  }
  for (const id of new Set(wanted.full)) {
    const b64 = await readPhotoBase64(id, 'full');
    if (b64) photoData[id] = `data:image/jpeg;base64,${b64}`;
  }
  return photoData;
}

/** The report: every item with its photo, then the receipts, then every photo full size. It is the same every time. */
export async function makeReport(): Promise<void> {
  const target = prepareReport();
  try {
    const doc = store.get();
    const now = Date.now();
    const photoData = await reportPhotos(doc);
    const html = buildReportHtml(doc, { generatedAt: now, photoData, appVersion: appVersion() });
    await deliverReport(target, html, reportFileName(doc, now));
    store.update((d) => markReport(d, now));
  } catch (e) {
    cancelReport(target);
    throw e;
  }
}

/** The subject and words of the dated-copy email. */
export function datedCopyEmail(doc: Doc, now: number): { subject: string; body: string } {
  const reference = inventoryReference(doc);
  const summary = homeSummary(doc);
  const subject = `${reportTitle(doc)}: home inventory, ${displayTime(now)} (ref ${reference})`;
  const body = [
    `This is a dated copy of my home inventory, made with Plainproof on ${displayDateTime(now)}.`,
    `${plural(summary.count, 'item')}, ${formatMoney(summary.totalCents, doc.settings.currency)} in all. Report reference ${reference}.`,
    '',
    'Keep this email. Its date is kept by the mail provider, so it shows this inventory existed on this day, which helps if there is ever an insurance claim. The PDF is the report; the CSV opens in any spreadsheet.',
  ].join('\n');
  return { subject, body };
}

/**
 * Emails a dated copy of this place's report (the same PDF as always, and the spreadsheet) for the person
 * to send to themselves. Only a send the Mail app confirms is recorded.
 */
export async function emailDatedCopy(): Promise<MailOutcome> {
  await store.flush();
  const doc = store.get();
  const now = Date.now();
  const html = buildReportHtml(doc, { generatedAt: now, photoData: await reportPhotos(doc), appVersion: appVersion() });
  const outcome = await emailReport({ html, csv: buildCsv(doc, { now }), baseName: reportFileName(doc, now), ...datedCopyEmail(doc, now) });
  if (outcome === 'sent') store.update((d) => markEmailed(d, now));
  return outcome;
}

/** The inventory as a spreadsheet. */
export async function exportSpreadsheet(): Promise<void> {
  const doc = store.get();
  const now = Date.now();
  await shareTextFile(`${reportFileName(doc, now)}.csv`, 'text/csv', 'public.comma-separated-values-text', buildCsv(doc, { now }));
}

/** Writes a backup of every place. With keep, the zip is left in the outbox (for iCloud Drive) and its uri returned. */
async function writeLibraryBackup(opts: { keep?: boolean } = {}): Promise<BackupResult & { uri: string; at: number }> {
  await store.flush();
  // A backup holds every place, not only the one being looked at.
  const library = store.library();
  const now = Date.now();
  const sink = createBackupSink(backupFileName(now), opts);
  try {
    const result = await writeBackup(
      library,
      { readPhoto: readPhotoBytes, readFile: readAttachment },
      { now, appVersion: appVersion(), onChunk: sink.onChunk, flush: sink.flush },
    );
    const uri = await sink.finish();
    return { ...result, uri, at: now };
  } catch (e) {
    await sink.abort();
    throw e;
  }
}

export async function backUp(): Promise<BackupResult> {
  const result = await writeLibraryBackup();
  store.updateLibrary((lib) => mapDocs(lib, (d) => markBackup(d, result.at)));
  return result;
}

/** A backup made for iCloud Drive: the zip stays on disk for the caller to copy, then drop. */
export async function backUpToFile(): Promise<BackupResult & { uri: string; at: number }> {
  return writeLibraryBackup({ keep: true });
}

/** Marks every place as backed up at `at` (after a backup reached iCloud Drive). */
export function markBackedUp(at: number): void {
  store.updateLibrary((lib) => mapDocs(lib, (d) => markBackup(d, at)));
}

export type RestoreOutcome =
  | { kind: 'cancelled' }
  | {
      kind: 'restored';
      items: number;
      rooms: number;
      places: number;
      photos: number;
      /** Photos the inventory names that the file did not hold. */
      missing: number;
      /** Walk-through videos restored. */
      videos: number;
      /** Videos the inventory names that the file did not hold (a backup may leave out videos too big for it). */
      missingFiles: number;
    };

/** Reads a backup the person picks and, if all of it is good, replaces everything (every place) with it. */
export async function restoreFromBackup(
  confirmReplace: (found: { items: number; rooms: number; places: number }) => Promise<boolean>,
): Promise<RestoreOutcome> {
  const picked = await pickBackupFile();
  if (!picked) return { kind: 'cancelled' };
  const staging = beginPhotoRestore();
  const fileStaging = beginAttachmentRestore();
  try {
    const seen = new Set<string>();
    const seenFiles = new Set<string>();
    const writes: Promise<void>[] = [];
    const reader = createBackupReader(
      Date.now(),
      (id, size, data) => {
        if (size === 'full') seen.add(id);
        writes.push(staging.write(id, size, data));
      },
      (name): ChunkSink => {
        // A file's pieces are written in order, one after another.
        const write = fileStaging.open(name);
        let chain: Promise<void> = Promise.resolve();
        return (chunk, final) => {
          chain = chain.then(() => write(chunk, final));
          writes.push(chain);
          if (final) seenFiles.add(name);
        };
      },
    );
    await picked.read(async (chunk, final) => {
      reader.push(chunk, final);
      await Promise.all(writes.splice(0));
    });
    await Promise.all(writes);
    const library = reader.finish();
    const found = { items: totalItems(library), rooms: totalRooms(library), places: library.places.length };
    if (!(await confirmReplace(found))) {
      await staging.abort();
      await fileStaging.abort();
      return { kind: 'cancelled' };
    }
    await staging.commit();
    await fileStaging.commit();
    // What is on the phone now is exactly what the file holds, so it counts as backed up as of now.
    const restoredAt = Date.now();
    await store.replace(mapDocs(library, (d) => markBackup(d, restoredAt)));
    const inUse = libraryPhotoIds(library);
    await removeOrphanPhotos(inUse);
    const filesInUse = libraryFileNames(library);
    await removeOrphanAttachments(filesInUse).catch(() => 0);
    const photos = [...inUse].filter((id) => seen.has(id)).length;
    const restoredFiles = [...filesInUse].filter((n) => seenFiles.has(n));
    return { kind: 'restored', ...found, photos, missing: inUse.size - photos, videos: restoredFiles.length, missingFiles: filesInUse.size - restoredFiles.length };
  } catch (e) {
    await staging.abort();
    await fileStaging.abort();
    throw e;
  }
}

/** Deletes video or document files no place points at any more. */
export async function dropFiles(names: string[]): Promise<void> {
  if (names.length === 0) return;
  const inUse = libraryFileNames(store.library());
  await deleteAttachments(names.filter((n) => !inUse.has(n))).catch(() => {});
}

/** Deletes the files of photos that were removed from an item (or of a deleted item). */
export async function dropPhotos(ids: string[]): Promise<void> {
  if (ids.length === 0) return;
  const inUse = libraryPhotoIds(store.library());
  await deletePhotos(ids.filter((id) => !inUse.has(id))).catch(() => {});
}

export async function loadSample(kind: 'home' | 'heavy'): Promise<Doc> {
  const now = Date.now();
  const doc = kind === 'heavy' ? heavyHome(now) : sampleHome(now);
  doc.settings.currency = store.get().settings.currency;
  await store.replace(libraryOf(doc));
  await removeOrphanPhotos(new Set()).catch(() => {});
  await removeOrphanAttachments(new Set()).catch(() => 0);
  return doc;
}

export async function eraseEverything(): Promise<void> {
  const currency = store.get().settings.currency;
  await store.replace(libraryOf(emptyDoc(Date.now(), currency)));
  await removeOrphanPhotos(new Set()).catch(() => {});
  await removeOrphanAttachments(new Set()).catch(() => 0);
}

/** Removes a place, everything in it and its photo files. The last place stays. */
export async function deletePlace(id: Id): Promise<void> {
  store.updateLibrary((lib) => removePlace(lib, id));
  await store.flush();
  await removeOrphanPhotos(libraryPhotoIds(store.library())).catch(() => {});
  await removeOrphanAttachments(libraryFileNames(store.library())).catch(() => 0);
}

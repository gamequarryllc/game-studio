import { ageCell, ageDay, itemAge } from './age';
import { toYmd } from './dates';
import { itemTotalCents, unitCents } from './selectors';
import { CATEGORY_LABELS, CONDITION_LABELS, LOSS_LABELS, type Claim, type Doc, type Item } from './types';

function decimal(cents: number | null): string {
  if (cents === null) return '';
  return `${Math.floor(cents / 100)}.${String(cents % 100).padStart(2, '0')}`;
}

/**
 * One CSV cell. Text that a spreadsheet would run as a formula gets a leading
 * apostrophe, so a note that starts with "=" stays a note.
 */
export function csvCell(value: string, isText = true): string {
  let v = value;
  if (isText && /^[=+\-@\t\r]/.test(v)) v = `'${v}`;
  return /[",\r\n]/.test(v) ? `"${v.replace(/"/g, '""')}"` : v;
}

/**
 * A code that must stay exactly as written (a serial or model number). Excel
 * and Numbers turn "0012345678" into 12345678, a 15-digit IMEI into
 * 3.56938E+14 and "3-4" into a date. Anything that looks like a number or a
 * date is written as ="…", which every spreadsheet shows as that text.
 */
export function codeCell(value: string): string {
  if (value === '') return '';
  if (/^[\d\s.,+\-/:eE]+$/.test(value) && /\d/.test(value)) return `"=""${value}"""`;
  return csvCell(value);
}

function basis(item: Item): string {
  if (item.valueCents !== null) return 'Replacement value';
  if (item.pricePaidCents !== null) return 'Price paid';
  return 'No value';
}

function firstTaken(item: Item): string {
  const taken = item.photos.map((p) => p.takenAt).filter((t): t is number => t !== null);
  return taken.length ? toYmd(new Date(Math.min(...taken))) : '';
}

/**
 * The columns, in the order insurers' contents forms put them: where it was,
 * what it is, how many, how old, its condition, then the money. The rest
 * (category, where the value and age came from, the record) follows.
 */
export const CSV_HEADER = [
  'Room',
  'Item',
  'Brand',
  'Model',
  'Serial number',
  'Quantity',
  'Age (years)',
  'Condition',
  'Price paid each',
  'Replacement value each',
  'Total value',
  'Category',
  'Value basis',
  'Purchase date',
  'Age from',
  'Purchased from',
  'Notes',
  'Photos',
  'Receipts',
  'Recorded',
  'First photo taken',
  'Warranty until',
  'Item ID',
] as const;

/** The columns a claim schedule adds in front. */
export const CLAIM_COLUMNS = ['Loss', 'What happened', 'Damage photos'] as const;

function ageFrom(item: Item): string {
  if (item.purchaseDate) return 'Purchase date';
  if (item.yearBought !== null) return `Owner’s estimate (bought about ${item.yearBought})`;
  return '';
}

/**
 * The inventory as a spreadsheet; with a claim, only that claim's items, with what happened to each in front.
 * Ages are worked out on the claim's date of loss, or for the inventory on the day it is made (`now`).
 */
export function buildCsv(doc: Doc, opts: { claim?: Claim | null; now?: number } = {}): string {
  const claim = !!opts.claim;
  const entries = new Map((opts.claim?.items ?? []).map((e) => [e.itemId, e]));
  const roomNames = new Map(doc.rooms.map((r) => [r.id, r.name]));
  const day = ageDay(opts.claim ?? null, opts.now ?? Date.now());
  const rows: string[] = [(claim ? [...CLAIM_COLUMNS, ...CSV_HEADER] : CSV_HEADER).join(',')];
  for (const room of doc.rooms) {
    for (const item of doc.items) {
      if (item.roomId !== room.id) continue;
      const entry = entries.get(item.id);
      if (claim && !entry) continue;
      rows.push(
        [
          ...(entry ? [LOSS_LABELS[entry.loss], csvCell(entry.note), String(entry.damagePhotos.length)] : []),
          csvCell(roomNames.get(item.roomId) ?? ''),
          csvCell(item.name),
          csvCell(item.brand),
          codeCell(item.model),
          codeCell(item.serial),
          String(item.quantity),
          ageCell(itemAge(item, day)),
          item.condition ? CONDITION_LABELS[item.condition] : '',
          decimal(item.pricePaidCents),
          decimal(item.valueCents),
          unitCents(item) === null ? '' : decimal(itemTotalCents(item)),
          csvCell(item.category ? CATEGORY_LABELS[item.category] : ''),
          basis(item),
          item.purchaseDate ?? '',
          ageFrom(item),
          csvCell(item.purchasedFrom),
          csvCell(item.notes),
          String(item.photos.length),
          String(item.receipts.length),
          toYmd(new Date(item.createdAt)),
          firstTaken(item),
          item.warrantyUntil ?? '',
          item.id,
        ].join(','),
      );
    }
  }
  // A byte-order mark so Excel reads accents correctly; CRLF as the format asks.
  return '\ufeff' + rows.join('\r\n') + '\r\n';
}

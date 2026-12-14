import { addItem, addRooms, emptyDraft, markReportDetails, setReminders, updateProfile, updateItem, draftFromItem } from '../actions';
import { ageCell, ageDay, ageLabel, itemAge } from '../age';
import { buildCsv } from '../csv';
import { emptyDoc, parseDoc } from '../doc';
import { libraryOf } from '../library';
import { planReminders } from '../reminders';
import { buildReportHtml, inventoryReference } from '../report';
import type { Doc, Photo } from '../types';

const NOW = new Date(2026, 10, 15, 9, 0).getTime();
const DAY = 86_400_000;

function photo(id: string, takenAt: number | null = null): Photo {
  return { id, width: 1600, height: 1200, takenAt, addedAt: NOW };
}

function home(): Doc {
  let doc = addRooms(emptyDoc(NOW), [{ name: 'Kitchen', icon: 'kitchen' }], NOW);
  const k = doc.rooms[0].id;
  doc = addItem(doc, { ...emptyDraft(k), name: 'Fridge', valueCents: 180000, purchaseDate: '2021-05-01', photos: [photo('fridge1')] }, NOW).doc;
  doc = addItem(doc, { ...emptyDraft(k), name: 'Table', valueCents: 60000, yearBought: 2018 }, NOW).doc;
  doc = addItem(doc, { ...emptyDraft(k), name: 'Laptop', valueCents: 200000 }, NOW).doc;
  return doc;
}

describe('item age', () => {
  it('works out an age from the purchase date, or from a rough year', () => {
    expect(itemAge({ purchaseDate: '2021-05-01', yearBought: null }, '2026-11-15')).toEqual({ years: 5.5, basis: 'date' });
    expect(itemAge({ purchaseDate: null, yearBought: 2018 }, '2026-11-15')).toEqual({ years: 8, basis: 'year' });
    expect(itemAge({ purchaseDate: null, yearBought: null }, '2026-11-15')).toBeNull();
    // Bought after the day asked about is not negative.
    expect(itemAge({ purchaseDate: '2026-11-20', yearBought: null }, '2026-11-15')?.years).toBe(0);
    expect(ageLabel({ years: 5.5, basis: 'date' })).toBe('5 years old');
    expect(ageLabel({ years: 0.4, basis: 'date' })).toBe('Under a year old');
    expect(ageLabel({ years: 1, basis: 'year' })).toBe('About 1 year old');
    expect(ageCell({ years: 5, basis: 'date' })).toBe('5.0');
    expect(ageCell({ years: 8, basis: 'year' })).toBe('8');
  });

  it('keeps a rough year only when there is no date, and never a year in the future', () => {
    const doc = home();
    expect(doc.items.map((i) => i.yearBought)).toEqual([null, 2018, null]);
    const withDate = addItem(doc, { ...emptyDraft(doc.rooms[0].id), name: 'Kettle', purchaseDate: '2024-02-02', yearBought: 2010 }, NOW).doc;
    expect(withDate.items[3]).toMatchObject({ purchaseDate: '2024-02-02', yearBought: null });
    const future = updateItem(doc, doc.items[1].id, { ...draftFromItem(doc.items[1]), yearBought: 2031 }, NOW);
    expect(future.items[1].yearBought).toBeNull();
    // From a file: a year that makes no sense is dropped.
    const raw = JSON.parse(JSON.stringify(doc));
    raw.items[1].yearBought = 1492;
    raw.items[2].yearBought = '2019';
    const back = parseDoc(raw, NOW);
    expect(back.items.map((i) => i.yearBought)).toEqual([null, null, null]);
    expect(parseDoc(JSON.parse(JSON.stringify(doc)), NOW).items[1].yearBought).toBe(2018);
  });

  it('is on the report and in the spreadsheet, as of the day it is made', () => {
    const doc = home();
    const html = buildReportHtml(doc, { generatedAt: NOW });
    expect(html).toContain('5 years old');
    expect(html).toContain('Bought about 2018<br>About 8 years old');
    const csv = buildCsv(doc, { now: NOW }).split('\r\n');
    expect(csv[1]).toContain('Fridge,,,,1,5.5,,,1800.00,1800.00,,Replacement value,2021-05-01,Purchase date,');
    expect(csv[2]).toContain('Table,,,,1,8,,,600.00,600.00,,Replacement value,,Owner’s estimate (bought about 2018),');
    expect(ageDay(NOW)).toBe('2026-11-15');
    expect(buildReportHtml(doc, { generatedAt: NOW + 400 * DAY })).toContain('6 years old');
  });

  it('leaves the report reference of an inventory without rough years as it was', () => {
    const doc = home();
    const without = { ...doc, items: doc.items.filter((i) => i.yearBought === null) };
    const before = inventoryReference(without);
    expect(inventoryReference({ ...without })).toBe(before);
    expect(inventoryReference(doc)).not.toBe(inventoryReference({ ...doc, items: doc.items.map((i) => ({ ...i, yearBought: null })) }));
  });
});

describe('the dated copy is gone', () => {
  it('an older save that was emailed still loads, without it, and the report and reminder no longer mention it', () => {
    const doc = setReminders(home(), { yearly: true });
    const old = JSON.parse(JSON.stringify(doc));
    old.meta.lastEmailedAt = NOW - 30 * DAY;
    const loaded = parseDoc(old, NOW);
    expect(loaded.items).toHaveLength(doc.items.length);
    expect('lastEmailedAt' in loaded.meta).toBe(false);
    const html = buildReportHtml(loaded, { generatedAt: NOW });
    expect(html).not.toContain('emailed');
    const [yearly] = planReminders(libraryOf(loaded), NOW);
    expect(yearly.kind).toBe('yearly');
    expect(yearly.title).toBe('A year since you updated your inventory');
    expect(yearly.body).not.toContain('email');
  });
});

describe('the report questions', () => {
  it('start unanswered, are remembered once gone through, and survive a reload', () => {
    const doc = home();
    expect(doc.meta.reportDetailsAt).toBeNull();
    const done = markReportDetails(doc, NOW);
    expect(done.meta.reportDetailsAt).toBe(NOW);
    expect(markReportDetails(done, NOW + DAY)).toBe(done);
    expect(parseDoc(JSON.parse(JSON.stringify(done)), NOW).meta.reportDetailsAt).toBe(NOW);
    expect(parseDoc(JSON.parse(JSON.stringify(doc)), NOW).meta.reportDetailsAt).toBeNull();
  });

  it('count as answered for an older save that already has an address, insurer or policy number', () => {
    const filled = JSON.parse(JSON.stringify(updateProfile(home(), { insurer: 'Example Mutual' })));
    delete filled.meta.reportDetailsAt;
    expect(parseDoc(filled, NOW).meta.reportDetailsAt).not.toBeNull();
    // The owner's name alone is copied to every new place, so it doesn't count.
    const named = JSON.parse(JSON.stringify(updateProfile(home(), { ownerName: 'Sam' })));
    delete named.meta.reportDetailsAt;
    expect(parseDoc(named, NOW).meta.reportDetailsAt).toBeNull();
  });
});

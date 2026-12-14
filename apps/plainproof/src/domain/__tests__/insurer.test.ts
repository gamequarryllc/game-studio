import { addClaim, addItem, damagePhotoIds, emptyDraft, itemDamagePhotoIds, markEmailed, setClaimItem, setClaimStep, setDamagePhotos, setReminders, updateClaim, updateItem, draftFromItem } from '../actions';
import { afterLossSteps, proofDueYmd } from '../afterLoss';
import { ageCell, ageDay, ageLabel, itemAge } from '../age';
import { claimPackagePlan } from '../claimPackage';
import { buildCsv } from '../csv';
import { emptyDoc, parseDoc, photoIdsInUse } from '../doc';
import { libraryOf } from '../library';
import { planReminders } from '../reminders';
import { buildReportHtml, inventoryReference, reportPhotoIds } from '../report';
import { addRooms } from '../actions';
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

/** A burst pipe: the fridge damaged (with two photos of it), the laptop stolen the same week. */
function withClaim(): Doc {
  let doc = addClaim(home(), 'c1', NOW);
  doc = updateClaim(doc, 'c1', { lossDate: '2026-11-10', cause: 'water' }, NOW);
  doc = setClaimItem(doc, 'c1', doc.items[0].id, 'damaged', 'Water came up through the base');
  doc = setDamagePhotos(doc, 'c1', doc.items[0].id, [photo('dmg1', NOW - DAY), photo('dmg2')]);
  return setClaimItem(doc, 'c1', doc.items[1].id, 'destroyed');
}

describe('item age', () => {
  it('works out an age from the purchase date, or from a rough year', () => {
    expect(itemAge({ purchaseDate: '2021-05-01', yearBought: null }, '2026-11-15')).toEqual({ years: 5.5, basis: 'date' });
    expect(itemAge({ purchaseDate: null, yearBought: 2018 }, '2026-11-15')).toEqual({ years: 8, basis: 'year' });
    expect(itemAge({ purchaseDate: null, yearBought: null }, '2026-11-15')).toBeNull();
    // Bought after the day asked about (a claim's date of loss before the purchase) is not negative.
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

  it('is on the report and in the spreadsheet, at the date of loss for a claim', () => {
    const doc = home();
    const html = buildReportHtml(doc, { includePhotos: false, includeReceipts: false, generatedAt: NOW });
    expect(html).toContain('5 years old');
    expect(html).toContain('Bought about 2018<br>About 8 years old');
    const csv = buildCsv(doc, { now: NOW }).split('\r\n');
    expect(csv[1]).toContain('Fridge,,,,1,5.5,,,1800.00,1800.00,,Replacement value,2021-05-01,Purchase date,');
    expect(csv[2]).toContain('Table,,,,1,8,,,600.00,600.00,,Replacement value,,Owner’s estimate (bought about 2018),');
    // Ages in a claim are as of the date of loss.
    const claimed = withClaim();
    expect(ageDay(claimed.claims[0], NOW)).toBe('2026-11-10');
    const schedule = buildReportHtml(claimed, { includePhotos: false, includeReceipts: false, generatedAt: NOW + 400 * DAY, claimId: 'c1' });
    expect(schedule).toContain('5 years old at the loss');
  });

  it('leaves the report reference of an inventory without rough years as it was', () => {
    const doc = home();
    const without = { ...doc, items: doc.items.filter((i) => i.yearBought === null) };
    const before = inventoryReference(without);
    expect(inventoryReference({ ...without })).toBe(before);
    expect(inventoryReference(doc)).not.toBe(inventoryReference({ ...doc, items: doc.items.map((i) => ({ ...i, yearBought: null })) }));
  });
});

describe('damage photos', () => {
  it('belong to an item in one claim, and count as in use', () => {
    const doc = withClaim();
    expect(doc.claims[0].items.map((e) => e.damagePhotos.map((p) => p.id))).toEqual([['dmg1', 'dmg2'], []]);
    expect(photoIdsInUse(doc).has('dmg1')).toBe(true);
    expect(damagePhotoIds(doc.claims[0])).toEqual(['dmg1', 'dmg2']);
    expect(itemDamagePhotoIds(doc, doc.items[0].id)).toEqual(['dmg1', 'dmg2']);
    // Only for an item that is in the claim.
    expect(setDamagePhotos(doc, 'c1', doc.items[2].id, [photo('x')])).toBe(doc);
    // Changing what happened keeps them; taking the item out drops them from the document.
    const lost = setClaimItem(doc, 'c1', doc.items[0].id, 'destroyed');
    expect(lost.claims[0].items[0].damagePhotos).toHaveLength(2);
    const out = setClaimItem(doc, 'c1', doc.items[0].id, null);
    expect(photoIdsInUse(out).has('dmg1')).toBe(false);
  });

  it('come back from a file, and a photo id already used by an item is not used twice', () => {
    const doc = withClaim();
    const raw = JSON.parse(JSON.stringify(doc));
    raw.claims[0].items[1].damagePhotos = [photo('fridge1'), photo('dmg3')];
    const back = parseDoc(raw, NOW);
    expect(back.claims[0].items[0].damagePhotos.map((p) => p.id)).toEqual(['dmg1', 'dmg2']);
    expect(back.claims[0].items[1].damagePhotos.map((p) => p.id)).toEqual(['dmg3']);
    // A claim saved before damage photos existed loads with none.
    delete raw.claims[0].items[0].damagePhotos;
    expect(parseDoc(raw, NOW).claims[0].items[0].damagePhotos).toEqual([]);
  });

  it('go into the schedule of loss and the claim package', () => {
    const doc = withClaim();
    const html = buildReportHtml(doc, {
      includePhotos: true,
      includeReceipts: true,
      includeAllPhotos: true,
      generatedAt: NOW,
      claimId: 'c1',
      photoData: { dmg1: 'data:image/jpeg;base64,AAAA', dmg2: 'data:image/jpeg;base64,BBBB', fridge1: 'data:image/jpeg;base64,CCCC' },
    });
    expect(html).toContain('2 photos of the damage, at the end');
    expect(html).toContain('Photos of the damage');
    expect(html).toContain('Damage 1 of 2');
    expect(html).toContain('Photos before the loss');
    expect(html.indexOf('Photos of the damage</h2>')).toBeLessThan(html.indexOf('Photos before the loss'));
    const ids = reportPhotoIds({ ...doc, items: [] }, { includePhotos: true, includeReceipts: true });
    expect(ids.full).toEqual([]);
    const plan = claimPackagePlan(doc, doc.claims[0], { generatedAt: NOW, reportExt: 'pdf' });
    expect(plan.map((e) => e.path)).toEqual(expect.arrayContaining(['Items/01 Kitchen - Fridge/Damage 1.jpg', 'Items/01 Kitchen - Fridge/Damage 2.jpg']));
    const readMe = plan.find((e) => e.path === 'Read me.txt');
    expect(readMe?.source.kind === 'text' && readMe.source.text).toContain('Photos named “Damage” were taken after the loss');
    const csv = buildCsv(doc, { claim: doc.claims[0], now: NOW }).split('\r\n');
    expect(csv[1].startsWith('Damaged,Water came up through the base,2,Kitchen,Fridge,')).toBe(true);
  });
});

describe('after-loss checklist', () => {
  it('lists the steps, ticks them off, and leaves out the police when nothing was stolen', () => {
    let doc = withClaim();
    let steps = afterLossSteps(doc, doc.claims[0], NOW);
    expect(steps.map((s) => s.key)).toEqual(['photos', 'keep', 'form', 'proof']);
    expect(steps.every((s) => !s.done)).toBe(true);
    // The fridge has damage photos, the table (destroyed) has none.
    expect(steps[0]).toMatchObject({ status: '1 of 2 damaged items have photos of the damage', statusTone: 'todo' });
    doc = setClaimStep(doc, 'c1', 'keep', true, NOW);
    expect(doc.claims[0].steps).toEqual({ keep: NOW });
    expect(setClaimStep(doc, 'c1', 'keep', true, NOW + 1)).toBe(doc);
    expect(setClaimStep(doc, 'c1', 'keep', false, NOW).claims[0].steps).toEqual({});
    // A theft brings the police step in.
    doc = setClaimItem(doc, 'c1', doc.items[2].id, 'stolen');
    steps = afterLossSteps(doc, doc.claims[0], NOW);
    expect(steps.map((s) => s.key)).toEqual(['photos', 'keep', 'police', 'form', 'proof']);
    expect(steps.find((s) => s.key === 'keep')?.done).toBe(true);
    // A new claim, before anything is known, shows every step.
    const fresh = addClaim(home(), 'c2', NOW);
    expect(afterLossSteps(fresh, fresh.claims[0], NOW)).toHaveLength(5);
  });

  it('works out when the proof of loss is due, and says when it is late', () => {
    let doc = withClaim();
    doc = updateClaim(doc, 'c1', { proofAskedOn: '2026-11-12' }, NOW);
    expect(proofDueYmd(doc.claims[0])).toBe('2027-01-11');
    const proof = afterLossSteps(doc, doc.claims[0], NOW).find((s) => s.key === 'proof');
    expect(proof).toMatchObject({ done: true, status: 'Usually due around Jan 11, 2027. Your insurer’s letter gives the real date.', statusTone: 'ok' });
    const late = afterLossSteps(doc, doc.claims[0], NOW + 70 * DAY).find((s) => s.key === 'proof');
    expect(late).toMatchObject({ statusTone: 'todo' });
    expect(late?.status).toContain('60 days passed on Jan 11, 2027');
    // A date in the future can't be when they asked.
    expect(updateClaim(doc, 'c1', { proofAskedOn: '2027-03-01' }, NOW).claims[0].proofAskedOn).toBeNull();
    // Kept in a save.
    const back = parseDoc(JSON.parse(JSON.stringify(setClaimStep(doc, 'c1', 'form', true, NOW))), NOW);
    expect(back.claims[0]).toMatchObject({ proofAskedOn: '2026-11-12', steps: { form: NOW } });
  });
});

describe('the dated copy', () => {
  it('is recorded when emailed, printed on the report, and the yearly reminder counts from it', () => {
    let doc = setReminders(home(), { yearly: true });
    const emailedAt = NOW - 30 * DAY;
    doc = markEmailed(doc, emailedAt);
    expect(parseDoc(JSON.parse(JSON.stringify(doc)), NOW).meta.lastEmailedAt).toBe(emailedAt);
    const html = buildReportHtml(doc, { includePhotos: false, includeReceipts: false, generatedAt: NOW });
    expect(html).toContain('Last copy emailed');
    expect(html).toContain('was last emailed from this phone on');
    const [yearly] = planReminders(libraryOf(doc), NOW);
    expect(yearly.kind).toBe('yearly');
    expect(new Date(yearly.fireAt).getFullYear()).toBe(2027);
    expect(new Date(yearly.fireAt).getMonth()).toBe(9);
    expect(yearly.title).toBe('Time for this year’s copy of your inventory');
    // Before any copy, the reminder says what to do too.
    const never = planReminders(libraryOf(setReminders(home(), { yearly: true })), NOW)[0];
    expect(never.body).toContain('email yourself a dated copy');
    expect(buildReportHtml(home(), { includePhotos: false, includeReceipts: false, generatedAt: NOW })).not.toContain('Last copy emailed');
  });
});

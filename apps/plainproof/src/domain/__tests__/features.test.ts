import { addItem, addRoomVideo, addRooms, deleteRoom, emptyDraft, setReminders } from '../actions';
import { emptyDoc, filesInUse, parseDoc, photoIdsInUse } from '../doc';
import { libraryOf } from '../library';
import { planReminders } from '../reminders';
import { readReceipt, serialCandidates } from '../scan';
import { needsSerial } from '../selectors';
import { CATEGORY_LABELS, type Doc } from '../types';

const NOW = new Date(2026, 10, 15, 9, 0).getTime();
const DAY = 86_400_000;

function home(): Doc {
  let doc = addRooms(emptyDoc(NOW), [{ name: 'Living room', icon: 'sofa' }, { name: 'Bedroom', icon: 'bed' }], NOW);
  const [lr, bed] = doc.rooms.map((r) => r.id);
  doc = addItem(doc, { ...emptyDraft(lr), name: 'Television', category: 'electronics', valueCents: 150000, warrantyUntil: '2027-01-10' }, NOW).doc;
  doc = addItem(doc, { ...emptyDraft(lr), name: 'Laptop', category: 'electronics', valueCents: 200000 }, NOW).doc;
  doc = addItem(doc, { ...emptyDraft(bed), name: 'Engagement ring', category: 'jewelry', valueCents: 600000 }, NOW).doc;
  doc = addItem(doc, { ...emptyDraft(bed), name: 'Watch', category: 'jewelry', valueCents: 90000 }, NOW).doc;
  return doc;
}

describe('categories', () => {
  it('asks for a firearm’s serial number, and names the new kinds as insurers do', () => {
    let doc = home();
    doc = addItem(doc, { ...emptyDraft(doc.rooms[1].id), name: 'Shotgun', category: 'firearms' }, NOW).doc;
    expect(needsSerial(doc.items.find((i) => i.name === 'Shotgun')!)).toBe(true);
    expect(CATEGORY_LABELS.jewelry).toBe('Jewelry, watches and furs');
    expect([CATEGORY_LABELS.silver, CATEGORY_LABELS.collectibles, CATEGORY_LABELS.business, CATEGORY_LABELS.rugs]).toEqual([
      'Silverware and fine china',
      'Collectibles',
      'Business equipment',
      'Rugs and textiles',
    ]);
  });

  it('keeps the new kinds through a save and a load', () => {
    let doc = home();
    doc = addItem(doc, { ...emptyDraft(doc.rooms[1].id), name: 'Baseball cards', category: 'collectibles', valueCents: 50000 }, NOW).doc;
    const back = parseDoc(JSON.parse(JSON.stringify(doc)), NOW);
    expect(back.items.find((i) => i.name === 'Baseball cards')!.category).toBe('collectibles');
  });

  it('opens a save from before claims and the policy were taken out, keeping every item and dropping the rest', () => {
    const doc = home();
    const [tv, laptop] = doc.items;
    const old = JSON.parse(JSON.stringify(doc));
    old.items[0].photos = [{ id: 'itemphoto1', width: 10, height: 10, takenAt: null, addedAt: NOW }];
    // 1.0.3 and before: several claims with damage photos, a policy with documents, and (older still) one claim and a loss on each item.
    old.claims = [
      {
        id: 'claim00001',
        name: 'Burst pipe',
        openedAt: NOW,
        lossDate: '2026-11-01',
        cause: 'water',
        claimNumber: 'CL-1',
        description: 'Water',
        items: [{ itemId: tv.id, loss: 'damaged', note: 'Soaked', damagePhotos: [{ id: 'damage0001', width: 10, height: 10, takenAt: null, addedAt: NOW }] }],
        steps: { photos: NOW },
        proofAskedOn: '2026-11-02',
      },
    ];
    old.claim = { name: 'Old claim' };
    old.items[1].loss = 'stolen';
    old.items[1].lossNote = 'Taken';
    old.policy = { contentsLimitCents: 1_000_000, deductibleCents: 50_000, categoryLimits: { jewelry: 150_000 }, documents: [{ id: 'policydoc1', name: 'Policy.pdf', kind: 'pdf', bytes: 10, addedAt: NOW }] };
    const back = parseDoc(old, NOW);
    expect(back.items.map((i) => i.id)).toEqual(doc.items.map((i) => i.id));
    expect(back.items.find((i) => i.id === laptop.id)).toEqual(laptop);
    expect(back.items[0].photos.map((p) => p.id)).toEqual(['itemphoto1']);
    expect('claims' in back || 'claim' in back || 'policy' in back).toBe(false);
    expect([...photoIdsInUse(back)]).toEqual(['itemphoto1']);
    expect(filesInUse(back).size).toBe(0);
    expect(JSON.stringify(back)).not.toMatch(/claim|policy"|damage0001|loss/i);
  });
});

describe('room videos', () => {
  it('adds and keeps videos, and drops them with their room', () => {
    let doc = home();
    const room = doc.rooms[0].id;
    doc = addRoomVideo(doc, room, { id: 'video00001', durationMs: 42000, bytes: 1000, takenAt: null, addedAt: NOW, ext: 'mov' });
    expect(filesInUse(doc).get('video00001')).toBe('video00001.mov');
    expect(parseDoc(JSON.parse(JSON.stringify(doc)), NOW).rooms[0].videos[0].durationMs).toBe(42000);
    doc = deleteRoom(doc, room, doc.rooms[1].id, NOW);
    expect(filesInUse(doc).size).toBe(0);
  });
});

describe('reminders', () => {
  it('plans nothing until a reminder is turned on', () => {
    expect(planReminders(libraryOf(home()), NOW)).toEqual([]);
  });

  it('plans a yearly look, a backup nudge and warranty endings', () => {
    let doc = setReminders(home(), { yearly: true, backup: true, warranty: true });
    doc = { ...doc, meta: { ...doc.meta, modifiedAt: NOW } };
    const plan = planReminders(libraryOf(doc), NOW);
    const kinds = plan.map((p) => p.kind);
    expect(kinds).toEqual(['yearly', 'backup', 'warranty']);
    expect(new Date(plan[0].fireAt).getFullYear()).toBe(2027);
    expect(plan[1].fireAt).toBe(new Date(2026, 10, 18, 18).getTime());
    expect(plan[2]).toMatchObject({ title: 'Warranty ending: Television', fireAt: new Date(2026, 11, 11, 10).getTime() });
  });

  it('does not nudge about a backup that is current, or a warranty already ending', () => {
    let doc = setReminders(home(), { backup: true, warranty: true });
    doc = { ...doc, meta: { ...doc.meta, lastBackupAt: NOW + 1 } };
    expect(planReminders(libraryOf(doc), NOW + 40 * DAY)).toEqual([]);
  });
});

describe('reading text from photos', () => {
  it('finds the serial number on a label', () => {
    const lines = ['NORVIK', 'MODEL OL65-A2', 'S/N: NV65A2X0418K', 'MADE IN KOREA', 'AC 120V 60Hz'];
    expect(serialCandidates(lines)[0]).toBe('NV65A2X0418K');
    expect(serialCandidates(['Serial Number', 'C02XK1ZZJGH5'])[0]).toBe('C02XK1ZZJGH5');
    expect(serialCandidates(['IMEI 356938035643809'])[0]).toBe('356938035643809');
    expect(serialCandidates(['Thank you'])).toEqual([]);
  });

  it('reads the date, total and shop from a receipt', () => {
    const lines = ['BRIGHTWAY', 'ELECTRONICS', 'Store 0418 Till 03', 'OLED TV 65IN 1,899.00', 'SUBTOTAL 2,101.99', 'TAX 168.16', 'TOTAL 2,270.15', '03/04/2021 14:22'];
    expect(readReceipt(lines, '2026-11-15')).toEqual({ date: '2021-03-04', totalCents: 227015, store: 'Brightway' });
    expect(readReceipt(['Corner Shop', '4 Mar 2021', 'Total', '12.50'], '2026-11-15')).toEqual({ date: '2021-03-04', totalCents: 1250, store: 'Corner Shop' });
    expect(readReceipt(['Shop', '01/01/2030', 'TOTAL 5.00'], '2026-11-15').date).toBeNull();
  });
});

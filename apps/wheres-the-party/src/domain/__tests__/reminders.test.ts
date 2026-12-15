import { emptyDoc, setRemindersOff } from '../doc';
import { planReminders } from '../reminders';
import type { Destination, Doc } from '../types';

const pcb = { id: 'pcb', name: 'Panama City Beach', short: 'Panama City Bch', state: 'FL', lat: 30, lng: -85, zoom: 12, areas: [] } as unknown as Destination;
const find = (id: string) => (id === 'pcb' ? pcb : undefined);

function docWith(level: 'interested' | 'planning' | 'going', week = '2027-03-13', cell?: string): Doc {
  return { ...emptyDoc(), intents: { [`pcb|${week}`]: { level, updatedAt: 0, ...(cell ? { cell } : {}) } } };
}

describe('planReminders', () => {
  it('nudges once, a month before the trip', () => {
    const plan = planReminders(docWith('interested'), new Date(2027, 0, 1), find);
    expect(plan).toHaveLength(1);
    expect(plan[0].day).toBe('2027-02-11');
    expect(plan[0].body).toBe('Panama City Bch is a month away. Still interested?');
  });
  it('falls back to a week before when marked late', () => {
    const plan = planReminders(docWith('planning'), new Date(2027, 1, 20), find);
    expect(plan[0].day).toBe('2027-03-06');
    expect(plan[0].body).toContain('a week away. Still planning on it?');
  });
  it('sends nothing once the trip is under a week away', () => {
    expect(planReminders(docWith('going'), new Date(2027, 2, 10), find)).toEqual([]);
  });
  it('asks Going people for a pin only if they have none', () => {
    expect(planReminders(docWith('going'), new Date(2027, 0, 1), find)[0].body).toContain('Drop a pin');
    expect(planReminders(docWith('going', '2027-03-13', '9zv'), new Date(2027, 0, 1), find)[0].body).toContain('Have fun');
  });
  it('sends nothing when turned off', () => {
    expect(planReminders(setRemindersOff(docWith('going'), true), new Date(2027, 0, 1), find)).toEqual([]);
  });
});

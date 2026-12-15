import { emptyDoc, intentKey, parseDocText, removeIntent, serializeDoc, setLevel, setPin, toggleSaved } from '../doc';

const key = intentKey('panama-city-beach', '2027-03-13');

describe('doc', () => {
  it('round-trips', () => {
    let doc = { ...emptyDoc(), adult: true };
    doc = toggleSaved(doc, 'miami');
    doc = setLevel(doc, key, 'planning', 5);
    doc = setPin(doc, key, 'dj7b6x', 6);
    expect(parseDocText(serializeDoc(doc))).toEqual(doc);
  });

  it('takes an intent back when the same level is tapped again', () => {
    let doc = setLevel(emptyDoc(), key, 'going', 1);
    expect(doc.intents[key].level).toBe('going');
    doc = setLevel(doc, key, 'going', 2);
    expect(doc.intents[key]).toBeUndefined();
  });

  it('keeps the pin when the level changes', () => {
    let doc = setPin(emptyDoc(), key, 'dj7b6x', 1);
    expect(doc.intents[key].level).toBe('interested');
    doc = setLevel(doc, key, 'going', 2);
    expect(doc.intents[key]).toMatchObject({ level: 'going', cell: 'dj7b6x' });
    doc = setPin(doc, key, undefined, 3);
    expect(doc.intents[key].cell).toBeUndefined();
    expect(removeIntent(doc, key).intents[key]).toBeUndefined();
  });

  it('toggles saved destinations', () => {
    const doc = toggleSaved(toggleSaved(emptyDoc(), 'miami'), 'miami');
    expect(doc.saved).toEqual([]);
  });

  it('refuses files it does not know and drops bad entries', () => {
    expect(() => parseDocText('{"version":2}')).toThrow();
    const doc = parseDocText(JSON.stringify({ version: 1, adult: 'yes', saved: ['a', 3], intents: { x: { level: 'maybe' }, y: { level: 'going', updatedAt: 4 } } }));
    expect(doc.adult).toBe(false);
    expect(doc.saved).toEqual(['a']);
    expect(Object.keys(doc.intents)).toEqual(['y']);
  });
});

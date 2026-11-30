import { makeRandom } from '../puzzle';
import { SENTENCES, TRY_SENTENCES, onTheWay, pickSentences, plain, sameSentence, sentencesFor } from '../typing';
import { WAYS, amountWords, earnStep, offerLine, practiceStep } from '../ways';

describe('typing as a way to unlock', () => {
  it('asks for one sentence more each time, and gives what any way gives', () => {
    expect([0, 1, 2, 3, 9].map(sentencesFor)).toEqual([2, 3, 4, 5, 11]);
    expect(sentencesFor(-1)).toBe(2);
    expect([0, 1, 2].map((n) => earnStep({ unlockWay: 'typing' }, n))).toEqual([
      { way: 'typing', count: 2, minutes: 15 },
      { way: 'typing', count: 3, minutes: 10 },
      { way: 'typing', count: 4, minutes: 5 },
    ]);
    expect(offerLine(earnStep({ unlockWay: 'typing' }, 0))).toBe('Type 2 sentences for 15 more minutes');
    expect(amountWords({ way: 'typing', count: 1 })).toBe('1 sentence');
    expect(practiceStep('typing')).toEqual({ way: 'typing', count: TRY_SENTENCES, minutes: 0 });
    expect(WAYS.typing.practice?.done(1)).toBe('1 sentence typed');
    expect(WAYS.typing.pro).toBe(true);
  });

  it('its sentences are plain: nothing a keyboard writes in two ways, and short enough for two lines', () => {
    expect(SENTENCES.length).toBeGreaterThanOrEqual(10);
    expect(new Set(SENTENCES.map(plain)).size).toBe(SENTENCES.length);
    for (const s of SENTENCES) {
      expect(s).toMatch(/^[A-Z][A-Za-z ,]+\.$/);
      expect(s.length).toBeLessThanOrEqual(52);
      expect(s).not.toMatch(/ {2}/);
    }
  });

  it('picks as many as asked, never the same twice in a row, and none twice until all were used', () => {
    for (let seed = 1; seed <= 40; seed += 1) {
      const few = pickSentences(4, makeRandom(seed));
      expect(few.length).toBe(4);
      expect(new Set(few).size).toBe(4);
      const many = pickSentences(SENTENCES.length + 5, makeRandom(seed));
      expect(many.length).toBe(SENTENCES.length + 5);
      expect(new Set(many.slice(0, SENTENCES.length)).size).toBe(SENTENCES.length);
      many.forEach((s, i) => expect(s).not.toBe(many[i + 1]));
    }
    expect(pickSentences(0, makeRandom(1))).toEqual([]);
    expect(pickSentences(3, makeRandom(1), ['Only one.'])).toEqual(['Only one.', 'Only one.', 'Only one.']);
    expect(pickSentences(3, makeRandom(1), [])).toEqual([]);
  });

  it('a sentence is right word for word, whatever the capitals, full stops and spaces', () => {
    const wanted = 'I chose this limit for a good reason.';
    expect(sameSentence('I chose this limit for a good reason.', wanted)).toBe(true);
    expect(sameSentence('i chose this limit for a good reason', wanted)).toBe(true);
    expect(sameSentence('  I  CHOSE this limit\nfor a good reason!! ', wanted)).toBe(true);
    expect(sameSentence('I chose this limit for a good reaso', wanted)).toBe(false);
    expect(sameSentence('I chose this limit for good reason.', wanted)).toBe(false);
    expect(sameSentence('I chose this limit for a good reason. x', wanted)).toBe(false);
    expect(sameSentence('', wanted)).toBe(false);
    // Words run together are not the sentence.
    expect(sameSentence('Ichosethislimitforagoodreason', wanted)).toBe(false);
  });

  it('says while typing whether it is still on the way', () => {
    const wanted = 'This could wait until tomorrow morning.';
    expect(onTheWay('', wanted)).toBe(true);
    expect(onTheWay('T', wanted)).toBe(true);
    expect(onTheWay('this could ', wanted)).toBe(true);
    expect(onTheWay('This could wai', wanted)).toBe(true);
    expect(onTheWay('This cold', wanted)).toBe(false);
    expect(onTheWay('This could wait until tomorrow morning. And', wanted)).toBe(false);
  });
});

import { pauseClock, pauseLeft, pauseMinutesFor, pauseSpoken } from '../pause';
import { WAYS, amountWords, earnStep, offerLine, practiceStep } from '../ways';

describe('a pause as a way to unlock', () => {
  it('waits a minute longer each time, and gives what any way gives', () => {
    expect([0, 1, 2, 3, 9].map(pauseMinutesFor)).toEqual([1, 2, 3, 4, 10]);
    expect(pauseMinutesFor(-2)).toBe(1);
    expect([0, 1, 2].map((n) => earnStep({ unlockWay: 'pause' }, n))).toEqual([
      { way: 'pause', count: 1, minutes: 15 },
      { way: 'pause', count: 2, minutes: 10 },
      { way: 'pause', count: 3, minutes: 5 },
    ]);
    expect(offerLine(earnStep({ unlockWay: 'pause' }, 1))).toBe('Take a 2-minute pause for 10 more minutes');
    expect(amountWords({ way: 'pause', count: 1 })).toBe('a 1-minute pause');
    expect(WAYS.pause.pro).toBe(true);
    // Nothing to try from Settings: it is only a wait.
    expect(practiceStep('pause')).toBeNull();
  });

  it('runs by the clock, so time away counts, and never goes below zero', () => {
    const start = 1_000_000;
    expect(pauseLeft(2, start, start)).toBe(120);
    expect(pauseLeft(2, start, start + 500)).toBe(120);
    expect(pauseLeft(2, start, start + 1000)).toBe(119);
    expect(pauseLeft(2, start, start + 119_001)).toBe(1);
    expect(pauseLeft(2, start, start + 120_000)).toBe(0);
    // The phone lay locked for an hour.
    expect(pauseLeft(2, start, start + 3_600_000)).toBe(0);
    // A clock set back does not make the wait longer than it shows.
    expect(pauseLeft(1, start, start - 5000)).toBe(65);
  });

  it('shows what is left as a clock, and says it in words', () => {
    expect(pauseClock(120)).toBe('2:00');
    expect(pauseClock(65)).toBe('1:05');
    expect(pauseClock(9)).toBe('0:09');
    expect(pauseClock(0)).toBe('0:00');
    expect(pauseClock(-3)).toBe('0:00');
    expect(pauseSpoken(120)).toBe('2 minutes');
    expect(pauseSpoken(61)).toBe('1 minute 1 second');
    expect(pauseSpoken(45)).toBe('45 seconds');
    expect(pauseSpoken(0)).toBe('0 seconds');
  });
});

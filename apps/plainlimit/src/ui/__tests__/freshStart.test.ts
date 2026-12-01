import { KEYBOARD_SCREENS, SETTLES_MS, freshStarts } from '../freshStart';

// The app has no types for node; these are the few pieces the test reads the source with.
interface Entry {
  name: string;
  isDirectory(): boolean;
}
declare const require: (name: string) => { readFileSync(file: string, encoding: string): string; readdirSync(folder: string, options: { withFileTypes: true }): Entry[]; join(...parts: string[]): string };
declare const __dirname: string;
const { readFileSync, readdirSync } = require('fs');
const { join } = require('path');

const SRC = join(__dirname, '..', '..');

/** Every file under a folder of the app's source, as paths from that folder. */
function files(folder: string, under = ''): string[] {
  return readdirSync(join(SRC, folder, under), { withFileTypes: true }).flatMap((entry) => {
    const path = under ? `${under}/${entry.name}` : entry.name;
    if (entry.isDirectory()) return entry.name === '__tests__' ? [] : files(folder, path);
    return /\.tsx?$/.test(entry.name) ? [path] : [];
  });
}

describe('the screens with a keyboard', () => {
  it('lists every screen with a text field, so Today draws the phone’s pictures afresh after each', () => {
    const hasField = (folder: string) => (path: string) => readFileSync(join(SRC, folder, path), 'utf8').includes('TextInput');
    // The ways to unlock (src/ui/ways) are drawn by the unlock screen and the morning check-in (its sums), so a text field in one of them is a keyboard on both.
    const inWays = (path: string) => path.startsWith('ways/');
    const wayFields = files('ui').filter(inWays).some(hasField('ui'));
    const drawsWay = files('app').filter((path) => readFileSync(join(SRC, 'app', path), 'utf8').includes('@/ui/ways'));
    const route = (path: string) => `/${path.replace(/\.tsx?$/, '')}`;
    const screens = [...new Set([...files('app').filter(hasField('app')).map(route), ...(wayFields ? drawsWay.map(route) : [])])].sort();
    expect(screens).toEqual([...KEYBOARD_SCREENS].sort());
    // A text field in any other shared piece would bring a keyboard to whichever screens draw it: list those screens then.
    expect(files('ui').filter((path) => !inWays(path)).filter(hasField('ui'))).toEqual([]);
    // And only these two screens draw a way.
    expect(drawsWay.sort()).toEqual(['morning.tsx', 'puzzle.tsx']);
  });
});

describe('fresh starts for the phone’s pictures', () => {
  beforeEach(() => jest.useFakeTimers());
  afterEach(() => jest.useRealTimers());

  it('leaves the pictures alone until a keyboard screen has gone, then takes them down and starts afresh', () => {
    const starts = freshStarts(() => false);
    const told = jest.fn();
    starts.listen(told);
    starts.front('/');
    starts.front('/record');
    starts.front('/');
    expect(starts.read()).toBe(0);
    // Under the sums nothing changes: Today looks the same as the screen comes up.
    starts.front('/puzzle');
    expect(starts.read()).toBe(0);
    expect(told).not.toHaveBeenCalled();
    // Gone: down at once, and back when its sheet and keyboard have had time to leave.
    starts.front('/');
    expect(starts.read()).toBe(-1);
    expect(told).toHaveBeenCalledTimes(1);
    jest.advanceTimersByTime(SETTLES_MS - 1);
    expect(starts.read()).toBe(-1);
    jest.advanceTimersByTime(1);
    expect(starts.read()).toBe(1);
    expect(told).toHaveBeenCalledTimes(2);
    // And again after the next one.
    starts.front('/ask');
    starts.front('/');
    jest.advanceTimersByTime(SETTLES_MS);
    expect(starts.read()).toBe(2);
  });

  it('waits on while a keyboard is still up, but not for ever', () => {
    let up = true;
    const starts = freshStarts(() => up);
    starts.front('/puzzle');
    starts.front('/');
    jest.advanceTimersByTime(SETTLES_MS);
    expect(starts.read()).toBe(-1);
    up = false;
    jest.advanceTimersByTime(SETTLES_MS);
    expect(starts.read()).toBe(1);
    // A keyboard that is never said to have gone holds it up for three waits at most.
    up = true;
    starts.front('/lock-message');
    starts.front('/settings');
    jest.advanceTimersByTime(SETTLES_MS * 3 - 1);
    expect(starts.read()).toBe(-1);
    jest.advanceTimersByTime(1);
    expect(starts.read()).toBe(2);
  });

  it('does not start afresh between one keyboard screen and the next, nor while one comes back', () => {
    const starts = freshStarts(() => false);
    starts.front('/puzzle');
    starts.front('/ask');
    jest.advanceTimersByTime(SETTLES_MS * 5);
    expect(starts.read()).toBe(0);
    starts.front('/');
    jest.advanceTimersByTime(SETTLES_MS / 2);
    starts.front('/puzzle');
    jest.advanceTimersByTime(SETTLES_MS * 5);
    // Still down under the keyboard screen that came back, and afresh once that one has gone too.
    expect(starts.read()).toBe(-1);
    starts.front('/');
    jest.advanceTimersByTime(SETTLES_MS);
    expect(starts.read()).toBe(1);
  });

  it('stops telling a listener that has left', () => {
    const starts = freshStarts(() => false);
    const told = jest.fn();
    const leave = starts.listen(told);
    leave();
    starts.front('/puzzle');
    starts.front('/');
    jest.advanceTimersByTime(SETTLES_MS);
    expect(told).not.toHaveBeenCalled();
  });
});

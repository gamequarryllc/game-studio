// The morning check-in opens once, however many things ask for it at once.

function fresh(): typeof import('../openMorning') {
  let mod: typeof import('../openMorning') | undefined;
  jest.isolateModules(() => {
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    mod = require('../openMorning');
  });
  return mod as typeof import('../openMorning');
}

describe('opening the morning check-in', () => {
  it('opens one when Today and the notification ask at the same moment', () => {
    const { openMorning } = fresh();
    const push = jest.fn();
    expect(openMorning(push, 1000)).toBe(true);
    expect(openMorning(push, 1200)).toBe(false);
    expect(push).toHaveBeenCalledTimes(1);
  });

  it('opens none while one is up, and one again once it has gone', () => {
    const { openMorning, morningShown, MORNING_ASK_MS } = fresh();
    const push = jest.fn();
    openMorning(push, 0);
    const gone = morningShown();
    expect(openMorning(push, MORNING_ASK_MS * 10)).toBe(false);
    gone();
    expect(openMorning(push, MORNING_ASK_MS * 10)).toBe(true);
    expect(push).toHaveBeenCalledTimes(2);
  });
});

import { deviceWordFor } from '@/platform/device';
import { touchAnchor, rememberTouch } from '@/platform/touch';
import { COLUMN, layoutFor } from '@/ui/layout';

describe('layout for every screen size', () => {
  it('keeps a phone full width', () => {
    const l = layoutFor(393, 852, false);
    expect(l).toMatchObject({ wide: false, split: false, columnWidth: 393 });
  });
  it('puts an iPad in a centred column, side by side only when wider than tall', () => {
    expect(layoutFor(834, 1210, false)).toMatchObject({ wide: true, split: false, columnWidth: COLUMN });
    expect(layoutFor(1376, 1032, false)).toMatchObject({ wide: true, split: true, columnWidth: COLUMN });
  });
  it('treats the iPhone Duo folded as a phone and open as wide', () => {
    expect(layoutFor(466, 678, false)).toMatchObject({ wide: false, split: false });
    expect(layoutFor(951, 669, false)).toMatchObject({ wide: true, split: true });
    expect(layoutFor(669, 951, false)).toMatchObject({ wide: false, split: false });
  });
  it('a narrow Split View window on an iPad is a phone layout', () => {
    expect(layoutFor(375, 1032, false)).toMatchObject({ wide: false, split: false });
  });
  it('the web preview stays phone-shaped unless the frame is off', () => {
    expect(layoutFor(1440, 900, true)).toMatchObject({ width: 480, wide: false, split: false });
  });
});

describe('device words', () => {
  it('names the device', () => {
    expect(deviceWordFor('ios', false)).toBe('iPhone');
    expect(deviceWordFor('ios', true)).toBe('iPad');
    expect(deviceWordFor('android', false)).toBe('phone');
    expect(deviceWordFor('android', false, true)).toBe('tablet');
    expect(deviceWordFor('web', false)).toBe('iPhone');
  });
});

describe('share sheet anchor', () => {
  it('points at a recent tap and forgets an old one', () => {
    rememberTouch(100, 200, 1_000);
    expect(touchAnchor(2_000)).toEqual({ x: 78, y: 178, width: 44, height: 44 });
    expect(touchAnchor(60_000)).toBeUndefined();
  });
});

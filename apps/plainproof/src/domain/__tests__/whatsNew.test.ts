import { compareVersions, releaseFor, releaseToShow, RELEASES, type Release } from '@/domain/whatsNew';

const RELS: Release[] = [
  { version: '1.0.5', notes: [{ art: 'add', title: 'B', body: 'b' }] },
  { version: '1.0.4', notes: [] },
  { version: '1.0.3', notes: [{ art: 'tabs', title: 'A', body: 'a' }] },
];

describe('What’s New', () => {
  it('compares versions', () => {
    expect(compareVersions('1.0.3', '1.0.3')).toBe(0);
    expect(compareVersions('1.0.10', '1.0.9')).toBe(1);
    expect(compareVersions('1.0', '1.0.1')).toBe(-1);
  });

  it('never shows on a fresh install', () => {
    expect(releaseToShow(null, '1.0.3', true, RELS)).toBeNull();
  });

  it('shows once to someone updating from a version that kept no record', () => {
    expect(releaseToShow(null, '1.0.3', false, RELS)?.version).toBe('1.0.3');
    expect(releaseToShow('1.0.3', '1.0.3', false, RELS)).toBeNull();
  });

  it('skips versions with nothing to show and shows only the newest', () => {
    expect(releaseToShow('1.0.3', '1.0.4', false, RELS)).toBeNull();
    expect(releaseToShow('1.0.3', '1.0.5', false, RELS)?.version).toBe('1.0.5');
    expect(releaseToShow(null, '1.0.5', false, RELS)?.version).toBe('1.0.5');
  });

  it('never shows notes for a version newer than the app', () => {
    expect(releaseToShow(null, '1.0.2', false, RELS)).toBeNull();
    expect(releaseFor('1.0.4', RELS)?.version).toBe('1.0.3');
  });

  it('keeps every note short', () => {
    for (const r of RELEASES) {
      for (const n of r.notes) {
        expect(n.title.length).toBeLessThanOrEqual(30);
        expect(n.body.length).toBeLessThanOrEqual(64);
        expect(`${n.title} ${n.body}`).not.toMatch(/claim|policy|insur/i);
      }
    }
  });
});

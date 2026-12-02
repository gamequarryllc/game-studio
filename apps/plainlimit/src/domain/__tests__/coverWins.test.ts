// Whose screen a covered app shows while the battery's cover is up
// (askFirst.ts, `coverWins`), walked through on a small model of how the
// phone keeps its covers: one list of covered apps and sites (Second
// thought's), one list kept open whatever is covered (the essentials), and
// one switch that covers everything but those. The phone's own code for this
// is Swift, which nothing here compiles: the model follows the same rule, and
// the last tests hold the Swift to it by its text.

import { coverWins } from '../askFirst';

declare const require: (name: string) => { readFileSync(file: string, encoding: string): string; join(...parts: string[]): string };
declare const __dirname: string;

type What = 'app' | 'site';
interface Thing {
  name: string;
  what: What;
}

const app = (name: string): Thing => ({ name, what: 'app' });
const site = (name: string): Thing => ({ name, what: 'site' });

/** The phone, as the library keeps it (Shared.swift: updateBlockInternal and the screen's lookup). */
function phone(essentials: Thing[], secondThought: Thing[]) {
  const kept = new Set(essentials.map((t) => t.name));
  const listed = new Set(secondThought.map((t) => t.name));
  // The list of covered apps and sites: Second thought's, while it is not open.
  let covered = new Set<string>();
  let all = false;
  /** Which screen stands for "everything is covered": the last one written for it. */
  let fallback = 'none';

  const coveredBy = (thing: Thing): ('all' | 'list')[] => {
    const by: ('all' | 'list')[] = [];
    // Everything but the essentials; websites are left alone.
    if (all && thing.what === 'app' && !kept.has(thing.name)) by.push('all');
    // What is kept open is never covered by a list either.
    if (covered.has(thing.name) && !kept.has(thing.name)) by.push('list');
    return by;
  };

  return {
    coverList: () => {
      covered = new Set(listed);
    },
    /** After a sum: just the one tapped comes off the list. */
    openTapped: (thing: Thing) => {
      covered.delete(thing.name);
    },
    coverAll: (screen: string) => {
      fallback = screen;
      all = true;
    },
    /** "Keep going": the battery's cover alone. */
    keepGoing: () => {
      all = false;
    },
    /** The recharge, or earned time: every cover off. */
    uncoverAll: () => {
      all = false;
      covered = new Set();
    },
    /** What someone opening `thing` sees, and what its second button leads to. */
    opens: (thing: Thing): string => {
      if (coveredBy(thing).length === 0) return 'opens';
      if (coverWins(all, thing.what, kept.has(thing.name))) return fallback;
      return listed.has(thing.name) ? 'second thought' : fallback;
    },
  };
}

describe("an app on Second thought's list when the battery runs out (the owner's phone, 2 December)", () => {
  const instagram = app('Instagram');
  const messages = app('Messages');
  const mail = app('Mail');
  const safari = app('Safari');
  const reddit = site('reddit.com');

  it('shows the battery\'s screen, with the way to earn time, not a sum that opens nothing', () => {
    const p = phone([messages, safari], [instagram, reddit]);
    p.coverList();
    // With charge: one sum.
    expect(p.opens(instagram)).toBe('second thought');
    expect(p.opens(mail)).toBe('opens');
    // The battery runs out. Before this rule Instagram went on showing Second thought's screen here.
    p.coverAll('empty');
    expect(p.opens(instagram)).toBe('empty');
    expect(p.opens(mail)).toBe('empty');
    // Essentials stay open whatever is covered.
    expect(p.opens(messages)).toBe('opens');
  });

  it('after time is earned the battery\'s cover is gone, and Second thought asks as it always does', () => {
    const p = phone([messages], [instagram]);
    p.coverList();
    p.coverAll('empty');
    // Earned time takes every cover off; the app puts Second thought's back (coverAskAgain).
    p.uncoverAll();
    p.coverList();
    expect(p.opens(instagram)).toBe('second thought');
    expect(p.opens(mail)).toBe('opens');
  });

  it('the last warning shows on it too, and "Keep going" leaves Second thought\'s cover on', () => {
    const p = phone([messages], [instagram]);
    p.coverList();
    p.coverAll('warning');
    expect(p.opens(instagram)).toBe('warning');
    p.keepGoing();
    expect(p.opens(instagram)).toBe('second thought');
    expect(p.opens(mail)).toBe('opens');
  });

  it('an app opened by a sum a moment before the battery ran out is behind the battery\'s screen as well', () => {
    const p = phone([messages], [instagram]);
    p.coverList();
    p.openTapped(instagram);
    expect(p.opens(instagram)).toBe('opens');
    p.coverAll('empty');
    expect(p.opens(instagram)).toBe('empty');
  });

  it('a website in a browser kept open is not the battery\'s to cover: it keeps its sum, and the sum opens it', () => {
    const p = phone([messages, safari], [instagram, reddit]);
    p.coverList();
    p.coverAll('empty');
    expect(p.opens(safari)).toBe('opens');
    expect(p.opens(reddit)).toBe('second thought');
    p.openTapped(reddit);
    expect(p.opens(reddit)).toBe('opens');
    // The app beside it on the list is still behind the battery's screen.
    expect(p.opens(instagram)).toBe('empty');
  });

  it('the morning check-in\'s screen wins the same way', () => {
    const p = phone([messages], [instagram]);
    p.coverList();
    p.coverAll('morning');
    expect(p.opens(instagram)).toBe('morning');
  });
});

describe('the rule itself', () => {
  it('only while everything is covered, only for apps, never for an essential', () => {
    expect(coverWins(true, 'app', false)).toBe(true);
    expect(coverWins(true, 'app', true)).toBe(false);
    expect(coverWins(true, 'site', false)).toBe(false);
    expect(coverWins(false, 'app', false)).toBe(false);
    expect(coverWins(false, 'site', false)).toBe(false);
  });
});

describe('the phone follows the same rule (the library patch)', () => {
  const { readFileSync } = require('fs');
  const { join } = require('path');
  const read = (file: string) => readFileSync(join(__dirname, '../../..', file), 'utf8');
  const patch = read('patches/react-native-device-activity+0.6.1.patch');
  const added = patch
    .split('\n')
    .filter((line) => line.startsWith('+'))
    .map((line) => line.slice(1))
    .join('\n');

  it('decides it in one place, by the same three cases', () => {
    const rule = added.slice(added.indexOf('func plainlimitCoverWins('), added.indexOf('func plainlimitCoverWins(') + 600);
    expect(rule).toContain('if !isBlockingAllModeEnabled() {\n    return false');
    // An app: the cover's, unless it is kept open.
    expect(rule).toContain('return !getCurrentWhitelist().applicationTokens.contains(applicationToken)');
    // A website keeps its list's screen; an app reached through its category alone is behind the cover.
    expect(rule).toContain('return webDomainToken == nil && categoryToken != nil');
  });

  it('asks it before looking for a list\'s own screen or buttons, which are found by the one lookup', () => {
    const asked = added.indexOf('if plainlimitCoverWins(');
    expect(asked).toBeGreaterThan(-1);
    expect(added.slice(asked, asked + 260)).toContain('return userDefaults?.dictionary(forKey: fallbackKey)');
    // The screen and the buttons both come from that lookup, so they cannot disagree.
    const library = (file: string) => read(`node_modules/react-native-device-activity/targets/${file}`);
    expect(library('ShieldConfiguration/ShieldConfigurationExtension.swift')).toContain('getActivitySelectionPrefixedConfigFromUserDefaults(\n      keyPrefix: SHIELD_CONFIGURATION_FOR_SELECTION_PREFIX');
    expect(library('ShieldAction/ShieldActionExtension.swift')).toContain('getActivitySelectionPrefixedConfigFromUserDefaults(\n    keyPrefix: SHIELD_ACTIONS_FOR_SELECTION_PREFIX');
    const shared = read('node_modules/react-native-device-activity/ios/Shared.swift');
    const lookup = shared.slice(shared.indexOf('func getActivitySelectionPrefixedConfigFromUserDefaults('), shared.indexOf('func plainlimitCoverWins('));
    expect(lookup.indexOf('if plainlimitCoverWins(')).toBeGreaterThan(-1);
    expect(lookup.indexOf('if plainlimitCoverWins(')).toBeLessThan(lookup.indexOf('tryGetActivitySelectionIdConfigKey('));
  });

  it('keeps the lists\' own covers up to date while everything is covered, so a sum on a website opens it', () => {
    expect(added).toContain('let listed: FamilyActivitySelection = difference(currentBlocklist, currentWhitelist)');
    expect(added).toContain('store.shield.applications = listed.applicationTokens');
    expect(added).toContain('store.shield.webDomains = listed.webDomainTokens');
  });

  it('"Keep going" takes the battery\'s cover off and nothing else', () => {
    const screens = read('src/platform/screenTime.ts');
    expect(screens).toContain("const KEEP_GOING: Action[] = [{ type: 'disableBlockAllMode' }];");
    expect(screens).toContain("if (effect === 'uncover') return { behavior: 'defer', actions: KEEP_GOING };");
  });
});

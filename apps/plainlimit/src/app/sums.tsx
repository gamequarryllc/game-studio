import { useRouter } from 'expo-router';
import { useState, type ReactNode } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';

import { pauseClock } from '@/domain/pause';
import { sumLevelFor } from '@/domain/pro';
import type { SumLevel } from '@/domain/puzzle';
import { SENTENCES } from '@/domain/typing';
import { DEFAULT_LENGTHS, DEFAULT_WAY, WAYS, ladderWords, lengthsOf, wayOf, type UnlockLengths, type WayId } from '@/domain/ways';
import { tap } from '@/platform/haptics';
import { DEV_TOOLS } from '@/platform/screenTime';
import { waysHere } from '@/platform/waysHere';
import { usePro } from '@/pro/pro';
import { settingsLocked, store } from '@/state/store';
import { FloorPicture } from '@/ui/FloorPicture';
import { Icon } from '@/ui/icons';
import { BigButton, Card, Label, Lead, Page, Pills, ProBadge, Title } from '@/ui/kit';
import { TagPairing } from '@/ui/TagPairing';
import { TagPicture } from '@/ui/TagPicture';
import { c, display } from '@/ui/theme';
import { useDay } from '@/ui/useDay';
import { WAY_ICON } from '@/ui/wayIcons';

// Settings > Do more > Earn time: what is done for more time once the battery
// is empty, and how long that time lasts (src/domain/ways.ts). Sums are free
// and the default; a way that needs Pro carries the mark, and choosing it
// without Pro shows what Pro adds. One way at a time, and the choices are
// closed while the battery is empty: the way is not something to change at the
// moment it is asked for. How hard the sums are stays here whatever the way:
// Second thought always asks for one. Up to build 137 the sums were a card on
// the Advanced page, which the owner had taken apart (2026-11-22: the extras
// were "kind of hidden" there).
//
// A tag is the one way that is not chosen with a tap alone: it needs a tag
// paired first (src/ui/TagPairing.tsx), and pairing one chooses it.

/** The ways offered in this copy of the app. With only sums there is nothing to choose, and no chooser. */
const OFFERED = waysHere();
/** In a test build: the ways that are not in the App Store copy yet (ways.ts, `launched`). */
const NOT_LAUNCHED = DEV_TOOLS ? OFFERED.filter((id) => !WAYS[id].launched) : [];
/** Two tiles to a row (a name and the Pro mark need the room on a small phone); an empty place fills the last row, so its tile keeps the width of the others. */
const FILLERS = OFFERED.length % 2;

export default function EarnTime() {
  // Drawn afresh each time: it asks the phone whether the settings are locked.
  'use no memo';
  const router = useRouter();
  const { settings, accent } = useDay();
  const isPro = usePro().isPro;
  const locked = settingsLocked();
  const level = sumLevelFor(settings, isPro);
  const way = wayOf(settings);
  const lengths = lengthsOf(settings);
  // Easy and hard sums are Pro: without it, choosing one shows what Pro adds.
  const chooseLevel = (next: SumLevel) => (next === 'normal' || isPro ? store.setSumLevel(next) : router.push('/pro?show=sums'));
  // The tag's tile was tapped with no tag paired yet: its pairing is shown, and the way stays as it was until a tag is paired.
  const [pairing, setPairing] = useState(false);
  // A way that is "coming soon" (ways.ts, `soon`) can be tapped to read what it will do, never chosen.
  const [peek, setPeek] = useState<WayId | null>(null);
  const chooseWay = (next: WayId) => {
    if (WAYS[next].soon) {
      setPairing(false);
      return setPeek(peek === next ? null : next);
    }
    setPeek(null);
    if (WAYS[next].pro && !isPro) return router.push('/pro?show=earn');
    const needsTag = next === 'tag' && !settings.tagId;
    setPairing(needsTag);
    if (!needsTag) store.setUnlockWay(next);
  };
  const tagShown = way.id === 'tag' || pairing;
  const chooseLengths = (next: UnlockLengths) => (next === DEFAULT_LENGTHS || isPro ? store.setUnlockLengths(next) : router.push('/pro?show=earn'));
  const about = ABOUT[way.id];

  return (
    <Page header top={8}>
      <Title>Earn time</Title>
      <Lead>What you do for more minutes once the battery is empty.</Lead>

      {locked ? <Text style={styles.note}>The battery is empty, so this is locked until it recharges.</Text> : null}

      {OFFERED.length > 1 ? (
        <Card style={{ paddingTop: 14, paddingBottom: 14, gap: 10, opacity: locked ? 0.6 : 1 }}>
          <Label>Earn it with</Label>
          <View accessibilityRole="radiogroup" style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8 }}>
            {OFFERED.map((id) => {
              const chosen = way.id === id;
              const soon = WAYS[id].soon === true;
              const needsPro = WAYS[id].pro && !isPro && !soon;
              return (
                <Pressable
                  key={id}
                  accessibilityRole="radio"
                  accessibilityLabel={`${WAYS[id].name}${soon ? ', coming soon' : needsPro ? ', Pro' : ''}`}
                  accessibilityState={{ checked: chosen, disabled: locked }}
                  aria-checked={chosen}
                  disabled={locked}
                  onPress={() => {
                    tap();
                    chooseWay(id);
                  }}
                  style={({ pressed }) => [styles.choice, chosen ? { borderColor: accent, borderWidth: 2, backgroundColor: 'rgba(244,245,242,0.06)' } : null, soon ? { borderStyle: 'dashed', opacity: peek === id ? 1 : 0.7 } : null, pressed ? { opacity: 0.8 } : null]}>
                  <View style={[styles.dot, chosen ? { backgroundColor: accent } : null]}>
                    <Icon name={WAY_ICON[id]} size={23} color={chosen ? c.onTone : c.ink2} />
                  </View>
                  <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
                    <Text numberOfLines={1} style={[styles.choiceName, chosen ? { color: c.ink } : null]}>
                      {WAYS[id].name}
                    </Text>
                    {needsPro ? <ProBadge /> : null}
                    {soon ? <Text style={styles.soon}>SOON</Text> : null}
                  </View>
                </Pressable>
              );
            })}
            {Array.from({ length: FILLERS }, (_, i) => (
              <View key={`filler-${i}`} style={[styles.choice, styles.filler]} />
            ))}
          </View>
          {peek ? (
            <View style={{ gap: 12, marginTop: 4 }}>
              {SOON[peek]?.picture?.(accent)}
              <Text style={styles.line}>{SOON[peek]?.line ?? `${WAYS[peek].name} is coming soon.`}</Text>
            </View>
          ) : tagShown ? (
            <View style={{ gap: 12, marginTop: 4 }}>
              <TagPairing
                tagId={settings.tagId}
                locked={locked}
                accent={accent}
                onPaired={(id) => {
                  store.pairTag(id);
                  setPairing(false);
                }}
              />
              {way.id === 'tag' ? <BigButton quiet label="Try it now" onPress={() => router.push('/puzzle?try=tag')} /> : null}
            </View>
          ) : about ? (
            <View style={{ gap: 12, marginTop: 4 }}>
              {about.picture?.(accent)}
              <Text style={styles.line}>{about.line}</Text>
              {way.practice ? <BigButton quiet label="Try it now" onPress={() => router.push(`/puzzle?try=${way.id}`)} /> : null}
            </View>
          ) : null}
          {NOT_LAUNCHED.length > 0 ? <Text style={styles.note}>Test build. Not in the App Store copy yet: {NOT_LAUNCHED.map((id) => WAYS[id].name).join(', ')}.</Text> : null}
        </Card>
      ) : null}

      <Card style={{ paddingTop: 14, paddingBottom: 14, gap: 12, opacity: locked ? 0.6 : 1 }}>
        <Label>How long each unlock lasts</Label>
        <Pills
          options={[
            { value: 'shorter', label: '15, then 10, then 5 minutes', wide: true },
            { value: 'ten', label: '10 minutes every time', spoken: `10 minutes every time${isPro ? '' : ', Pro'}`, pro: !isPro, wide: true },
            { value: 'five', label: '5 minutes every time', spoken: `5 minutes every time${isPro ? '' : ', Pro'}`, pro: !isPro, wide: true },
          ]}
          chosen={lengths}
          accent={accent}
          onChange={(next) => (locked ? undefined : chooseLengths(next))}
        />
        {/* The day's first three unlocks, the way and the lengths together. */}
        <Text style={styles.note}>{ladderWords(settings)}</Text>
      </Card>

      <Card style={{ paddingTop: 14, paddingBottom: 16, gap: 14, opacity: locked ? 0.6 : 1 }}>
        <Label>How hard the sums are</Label>
        {/* One sum of the chosen level, as it looks on the sums screen. */}
        <View accessible accessibilityLabel={`Like ${SUM_LIKE[level]}`} style={styles.sample}>
          <Text style={[styles.sum, { color: accent }]}>{SUM_LIKE[level]}</Text>
        </View>
        <Pills options={[{ value: 'easy', label: 'Easy', pro: !isPro }, { value: 'normal', label: 'Normal' }, { value: 'hard', label: 'Hard', pro: !isPro }]} chosen={level} accent={accent} onChange={(next) => (locked ? undefined : chooseLevel(next))} />
        <Text style={styles.note}>{way.id === DEFAULT_WAY ? 'For earning time, and for Second thought.' : 'Second thought still asks for one sum.'}</Text>
      </Card>
    </Page>
  );
}

/** What is said about a way under the choice, once it is the one chosen. Sums need no telling: their own card is below. A tag has its pairing there instead. */
const ABOUT: Partial<Record<WayId, { picture?: (accent: string) => ReactNode; line: string }>> = {
  pushUps: {
    picture: (accent) => <FloorPicture accent={accent} k={0.9} />,
    line: 'Lay your phone flat on the floor under your face, screen up. The front camera counts each push-up. The picture stays on your iPhone and is never saved or sent.',
  },
  typing: {
    picture: () => (
      <View accessible accessibilityLabel={`Like: ${SENTENCES[0]}`} style={[styles.sample, { paddingHorizontal: 16 }]}>
        <Text style={styles.sentence}>{SENTENCES[0]}</Text>
      </View>
    ),
    line: 'Plain sentences like this one, typed out word for word. Capitals and full stops don’t matter.',
  },
  pause: {
    picture: (accent) => (
      <View accessible accessibilityLabel="A one-minute countdown" style={styles.sample}>
        <Text style={[styles.sum, { color: accent }]}>{pauseClock(60)}</Text>
      </View>
    ),
    line: 'Nothing to do but wait, a minute longer each time. It runs by the clock, so you can put your phone down.',
  },
};

/** What is said about a way that is "coming soon", when its tile is tapped: what it will do. */
const SOON: Partial<Record<WayId, { picture?: (accent: string) => ReactNode; line: string }>> = {
  tag: {
    picture: (accent) => <TagPicture accent={accent} />,
    line: 'Coming soon. Stick a small NFC tag somewhere away from your phone, like the kitchen or your desk, and scan it to earn more time. Getting up is the point.',
  },
};

/** One sum of each level, as on the sums screen. */
const SUM_LIKE: Record<SumLevel, string> = { easy: '47 + 8', normal: '47 + 38', hard: '347 + 86' };

const styles = StyleSheet.create({
  choice: { flexGrow: 1, flexBasis: '45%', borderRadius: 16, borderWidth: 1.5, borderColor: c.rule, backgroundColor: c.ground, paddingTop: 12, paddingBottom: 11, paddingHorizontal: 6, alignItems: 'center', gap: 7 },
  filler: { borderColor: 'transparent', backgroundColor: 'transparent', paddingTop: 0, paddingBottom: 0 },
  dot: { width: 40, height: 40, borderRadius: 20, backgroundColor: c.raised, alignItems: 'center', justifyContent: 'center' },
  choiceName: { fontSize: 15, lineHeight: 19, fontWeight: '600', color: c.ink2 },
  line: { fontSize: 15, lineHeight: 21, color: c.ink2 },
  sample: { alignItems: 'center', paddingVertical: 14, borderRadius: 16, backgroundColor: c.ground, borderWidth: 1.5, borderColor: c.rule },
  sum: { fontFamily: display.bold, fontSize: 44, lineHeight: 48, letterSpacing: -1.2 },
  sentence: { fontFamily: display.semi, fontSize: 20, lineHeight: 26, color: c.ink, textAlign: 'center' },
  note: { fontSize: 14, lineHeight: 19, color: c.ink3 },
  soon: { fontSize: 10.5, fontWeight: '800', letterSpacing: 0.8, color: c.ink3, borderWidth: 1, borderColor: c.outline, borderRadius: 6, paddingHorizontal: 5, paddingVertical: 1, overflow: 'hidden' },
});

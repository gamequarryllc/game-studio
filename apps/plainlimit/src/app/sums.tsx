import { useRouter } from 'expo-router';
import type { ReactNode } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';

import { sumLevelFor, type ProFeatureKey } from '@/domain/pro';
import type { SumLevel } from '@/domain/puzzle';
import { DEFAULT_WAY, WAYS, WAY_IDS, amountWords, earnStep, wayOf, type WayId } from '@/domain/ways';
import { tap } from '@/platform/haptics';
import { usePro } from '@/pro/pro';
import { settingsLocked, store } from '@/state/store';
import { FloorPicture } from '@/ui/FloorPicture';
import { Icon } from '@/ui/icons';
import { BigButton, Card, Label, Lead, Page, Pills, ProBadge, Title } from '@/ui/kit';
import { c, display } from '@/ui/theme';
import { useDay } from '@/ui/useDay';
import { WAY_ICON } from '@/ui/wayIcons';

// Settings > Do more > Earn time: the way more time is earned once the
// battery is empty (src/domain/ways.ts). Sums are free and the default; a way
// that needs Pro carries the mark, and choosing it without Pro shows what Pro
// adds. One way at a time, and the choice is closed while the battery is
// empty: the way is not something to change at the moment it is asked for.
// How hard the sums are stays here whatever the way: Second thought always
// asks for one. Up to build 137 the sums were a card on the Advanced page,
// which the owner had taken apart (2026-11-22: the extras were "kind of
// hidden" there).

export default function EarnTime() {
  // Drawn afresh each time: it asks the phone whether the settings are locked.
  'use no memo';
  const router = useRouter();
  const { settings, accent } = useDay();
  const isPro = usePro().isPro;
  const locked = settingsLocked();
  const level = sumLevelFor(settings, isPro);
  const way = wayOf(settings);
  // Easy and hard sums are Pro: without it, choosing one shows what Pro adds.
  const chooseLevel = (next: SumLevel) => (next === 'normal' || isPro ? store.setSumLevel(next) : router.push('/pro?show=sums'));
  const chooseWay = (next: WayId) => (!WAYS[next].pro || isPro ? store.setUnlockWay(next) : router.push(`/pro?show=${PRO_CARD[next] ?? ''}`));
  const about = ABOUT[way.id];

  return (
    <Page header top={8}>
      <Title>Earn time</Title>
      <Lead>What you do for more minutes once the battery is empty.</Lead>

      <Card style={{ paddingTop: 14, paddingBottom: 14, gap: 10, opacity: locked ? 0.6 : 1 }}>
        <Label>Earn it with</Label>
        <View accessibilityRole="radiogroup" style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8 }}>
          {WAY_IDS.map((id) => {
            const chosen = way.id === id;
            const needsPro = WAYS[id].pro && !isPro;
            return (
              <Pressable
                key={id}
                accessibilityRole="radio"
                accessibilityLabel={`${WAYS[id].name}${needsPro ? ', Pro' : ''}`}
                accessibilityState={{ checked: chosen, disabled: locked }}
                aria-checked={chosen}
                disabled={locked}
                onPress={() => {
                  tap();
                  chooseWay(id);
                }}
                style={({ pressed }) => [styles.choice, chosen ? { borderColor: accent, borderWidth: 2, backgroundColor: 'rgba(244,245,242,0.06)' } : null, pressed ? { opacity: 0.8 } : null]}>
                <View style={[styles.dot, chosen ? { backgroundColor: accent } : null]}>
                  <Icon name={WAY_ICON[id]} size={23} color={chosen ? c.onTone : c.ink2} />
                </View>
                <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
                  <Text numberOfLines={1} style={[styles.choiceName, chosen ? { color: c.ink } : null]}>
                    {WAYS[id].name}
                  </Text>
                  {needsPro ? <ProBadge /> : null}
                </View>
              </Pressable>
            );
          })}
        </View>
        {about ? (
          <View style={{ gap: 12, marginTop: 4 }}>
            {about.picture(accent)}
            <Text style={styles.line}>{about.line}</Text>
            <Text style={styles.note}>{ladderWords(settings, way.id)}</Text>
            {way.practice ? <BigButton quiet label="Try it now" onPress={() => router.push(`/puzzle?try=${way.id}`)} /> : null}
          </View>
        ) : null}
        {locked ? <Text style={styles.note}>The battery is empty, so this is locked until it recharges.</Text> : null}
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

/** The day's first three unlocks, this way: "10 push-ups for 15 minutes, then 15 for 10, then 20 for 5." */
function ladderWords(settings: Parameters<typeof earnStep>[0], way: WayId): string {
  const [first, second, third] = [0, 1, 2].map((n) => earnStep({ ...settings, unlockWay: way }, n));
  return `${amountWords(first)} for ${first.minutes} minutes, then ${second.count} for ${second.minutes}, then ${third.count} for ${third.minutes}.`;
}

/** What is said about a way under the choice, once it is the one chosen. Sums need no telling: their own card is below. */
const ABOUT: Partial<Record<WayId, { picture: (accent: string) => ReactNode; line: string }>> = {
  pushUps: {
    picture: (accent) => <FloorPicture accent={accent} k={0.9} />,
    line: 'Lay your phone flat on the floor under your face, screen up. The front camera counts each push-up. The picture stays on your iPhone and is never saved or sent.',
  },
};

/** The Pro screen's card for a way that needs Pro. */
const PRO_CARD: Partial<Record<WayId, ProFeatureKey>> = { pushUps: 'pushUps' };

/** One sum of each level, as on the sums screen. */
const SUM_LIKE: Record<SumLevel, string> = { easy: '47 + 8', normal: '47 + 38', hard: '347 + 86' };

const styles = StyleSheet.create({
  choice: { flexGrow: 1, flexBasis: '30%', borderRadius: 16, borderWidth: 1.5, borderColor: c.rule, backgroundColor: c.ground, paddingTop: 12, paddingBottom: 11, paddingHorizontal: 6, alignItems: 'center', gap: 7 },
  dot: { width: 40, height: 40, borderRadius: 20, backgroundColor: c.raised, alignItems: 'center', justifyContent: 'center' },
  choiceName: { fontSize: 15, lineHeight: 19, fontWeight: '600', color: c.ink2 },
  line: { fontSize: 15, lineHeight: 21, color: c.ink2 },
  sample: { alignItems: 'center', paddingVertical: 14, borderRadius: 16, backgroundColor: c.ground, borderWidth: 1.5, borderColor: c.rule },
  sum: { fontFamily: display.bold, fontSize: 44, lineHeight: 48, letterSpacing: -1.2 },
  note: { fontSize: 14, lineHeight: 19, color: c.ink3 },
});

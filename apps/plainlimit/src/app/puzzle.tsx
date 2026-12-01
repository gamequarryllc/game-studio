import { useLocalSearchParams, useRouter } from 'expo-router';
import { useState } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { cellsLeft } from '@/domain/battery';
import { clockLabelOf } from '@/domain/day';
import { photoFor } from '@/domain/photos';
import { DEFAULT_WAY, WAYS, amountWords, earnStep, inDefaultWay, isWayId, practiceStep } from '@/domain/ways';
import { success } from '@/platform/haptics';
import { store } from '@/state/store';
import { BigButton } from '@/ui/kit';
import { PhotoPause } from '@/ui/PhotoPause';
import { c, display } from '@/ui/theme';
import { useDay } from '@/ui/useDay';
import { WAY_SCREENS } from '@/ui/ways';

// "Work for it": a little work for a little more time. Each unlock since the
// last recharge asks for more and, unless the same length is chosen for all,
// gives fewer minutes. What the work is depends on the way chosen: sums, the
// default, or another (src/domain/ways.ts). This screen is the same for every
// way: it shows the way's own screen (src/ui/ways), grants the time when that
// says it is done, says what was earned, and offers the way out.
//
// `?try=<way>`, from Settings, tries a way with nothing to earn.

export default function Puzzle() {
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const { settings, day } = useDay();
  const { try: tried } = useLocalSearchParams<{ try?: string }>();

  // The unlock is fixed when the screen opens, so earning the time (which
  // raises the count) does not change what is on the screen.
  const [opened] = useState(() => {
    const practice = isWayId(tried) ? practiceStep(tried) : null;
    return { practice: practice !== null, step: practice ?? earnStep(settings, day.topUps), earnedBefore: day.topUps };
  });
  const { practice } = opened;
  // Sums stand in for a way that can't be done right now; the way's screen asks for it.
  const [inDefault, setInDefault] = useState(false);
  const step = inDefault ? inDefaultWay(opened.step, opened.earnedBefore) : opened.step;
  const way = WAYS[opened.step.way];
  const [done, setDone] = useState(false);
  const [earnedUntil, setEarnedUntil] = useState<string | null>(null);
  // The person's own photo first, where there are any (photos.ts): one each unlock, in turn. Not for a try from Settings.
  const [photo, setPhoto] = useState(() => (practice ? null : photoFor(settings.photos ?? [], opened.earnedBefore)));

  const finish = () => {
    success();
    if (!practice) {
      store.earnTopUp();
      setEarnedUntil(store.get().doc.day.unlockedUntil);
    }
    setDone(true);
  };

  const leave = () => (router.canGoBack() ? router.back() : router.replace('/'));
  const frame = { paddingTop: insets.top + 40, paddingBottom: insets.bottom + 28 };

  const hasBattery = cellsLeft(day.usedMinutes, settings.goalMinutes) > 0;
  if (!practice && !done && (settings.emptyLevel !== 'work' || hasBattery)) {
    return (
      <View style={[styles.page, frame]}>
        <View style={{ gap: 10 }}>
          <Text accessibilityRole="header" style={styles.title}>
            Nothing to earn
          </Text>
          <Text style={styles.lead}>{hasBattery ? `Your battery still has charge. ${way.notNow.charged}` : way.notNow.off}</Text>
        </View>
        <BigButton label="Back" onPress={leave} />
      </View>
    );
  }

  if (done && practice) {
    // What the day's first unlock would be, this way.
    const first = earnStep({ ...settings, unlockWay: way.id }, 0);
    return (
      <View style={[styles.page, frame]}>
        <View style={{ gap: 10 }}>
          <Text accessibilityRole="header" style={styles.title}>
            {way.practice?.done(opened.step.count)}
          </Text>
          <Text style={styles.lead}>
            That&apos;s how it works. When your battery is empty, it&apos;s {amountWords(first)} for {first.minutes} more minutes.
          </Text>
        </View>
        <BigButton label="Done" onPress={leave} />
      </View>
    );
  }

  if (done) {
    // The day as it stands now, with the time just earned in it.
    const after = earnStep(settings, day.topUps);
    return (
      <View style={[styles.page, frame]}>
        <View style={{ gap: 10 }}>
          <Text accessibilityRole="header" style={styles.title}>
            {step.minutes} minutes earned
          </Text>
          <Text style={styles.lead}>{earnedUntil ? `Your apps open until ${clockLabelOf(new Date(earnedUntil))}. The battery is still empty.` : 'The battery is still empty.'}</Text>
          <Text style={styles.small}>
            Next time it&apos;s {amountWords(after)} for {after.minutes} minutes.
          </Text>
        </View>
        <BigButton label="Done" onPress={leave} />
      </View>
    );
  }

  if (photo) return <PhotoPause photo={photo} minutes={step.minutes} onStop={leave} onGoOn={() => setPhoto(null)} />;

  const WayScreen = WAY_SCREENS[step.way];
  const canUseDefault = !practice && !inDefault && step.way !== DEFAULT_WAY;
  return (
    <View style={[styles.page, frame]}>
      <View style={{ gap: 26 }}>
        <WayScreen key={step.way} step={step} title={practice ? (way.practice?.title ?? way.name) : `Earn ${step.minutes} minutes`} practice={practice} onDone={finish} onUseDefault={canUseDefault ? () => setInDefault(true) : undefined} />
      </View>

      <Pressable accessibilityRole="button" onPress={leave} style={({ pressed }) => [styles.stop, pressed ? { opacity: 0.6 } : null]}>
        <Text style={styles.stopText}>Never mind, I&apos;ll stop</Text>
      </Pressable>
    </View>
  );
}

const styles = StyleSheet.create({
  page: { flex: 1, backgroundColor: c.ground, paddingHorizontal: 24, justifyContent: 'space-between' },
  title: { fontFamily: display.bold, fontSize: 40, lineHeight: 42, letterSpacing: -1.2, color: c.ink },
  lead: { fontSize: 16, lineHeight: 22, color: c.ink2 },
  small: { fontSize: 14, lineHeight: 20, color: c.ink3 },
  stop: { minHeight: 44, alignItems: 'center', justifyContent: 'center' },
  stopText: { fontSize: 16, fontWeight: '600', color: c.ink, textDecorationLine: 'underline' },
});

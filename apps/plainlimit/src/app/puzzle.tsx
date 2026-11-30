import { useRouter } from 'expo-router';
import { useState } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { cellsLeft } from '@/domain/battery';
import { clockLabel, clockLabelOf } from '@/domain/day';
import { WAYS, amountWords, earnStep } from '@/domain/ways';
import { success } from '@/platform/haptics';
import { store } from '@/state/store';
import { BigButton } from '@/ui/kit';
import { c, display } from '@/ui/theme';
import { useDay } from '@/ui/useDay';
import { WAY_SCREENS } from '@/ui/ways';

// "Work for it": a little work for a little more time. Each unlock since the
// last recharge asks for more and, unless the same length is chosen for all,
// gives fewer minutes. What the work is depends on the way chosen: sums, the
// default, or another (src/domain/ways.ts). This screen is the same for every
// way: it says what is being earned, shows the way's own screen
// (src/ui/ways), grants the time when that says it is done, and offers the
// way out.

export default function Puzzle() {
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const { settings, day } = useDay();

  // The unlock is fixed when the screen opens, so earning the time (which
  // raises the count) does not change what is on the screen.
  const [step] = useState(() => earnStep(settings, day.topUps));
  const [earnedUntil, setEarnedUntil] = useState<string | null>(null);

  const earn = () => {
    success();
    store.earnTopUp();
    setEarnedUntil(store.get().doc.day.unlockedUntil);
  };

  const leave = () => (router.canGoBack() ? router.back() : router.replace('/'));
  const frame = { paddingTop: insets.top + 40, paddingBottom: insets.bottom + 28 };

  const hasBattery = cellsLeft(day.usedMinutes, settings.goalMinutes) > 0;
  if (earnedUntil === null && (settings.emptyLevel !== 'work' || hasBattery)) {
    return (
      <View style={[styles.page, frame]}>
        <View style={{ gap: 10 }}>
          <Text accessibilityRole="header" style={styles.title}>
            Nothing to earn
          </Text>
          <Text style={styles.lead}>{hasBattery ? 'Your battery still has charge. Sums are for when it is empty.' : 'Sums are switched off. Choose “Work for it” in Settings to use them.'}</Text>
        </View>
        <BigButton label="Back" onPress={leave} />
      </View>
    );
  }

  if (earnedUntil !== null) {
    // The day as it stands now, with the time just earned in it.
    const after = earnStep(settings, day.topUps);
    return (
      <View style={[styles.page, frame]}>
        <View style={{ gap: 10 }}>
          <Text accessibilityRole="header" style={styles.title}>
            {step.minutes} minutes earned
          </Text>
          <Text style={styles.lead}>Your apps open until {clockLabelOf(new Date(earnedUntil))}. The battery is still empty.</Text>
          <Text style={styles.small}>
            Next time it&apos;s {amountWords(after)} for {after.minutes} minutes.
          </Text>
        </View>
        <BigButton label="Done" onPress={leave} />
      </View>
    );
  }

  const WayScreen = WAY_SCREENS[step.way];
  return (
    <View style={[styles.page, frame]}>
      <View style={{ gap: 26 }}>
        <View style={{ gap: 10 }}>
          <Text accessibilityRole="header" style={styles.title}>
            Earn {step.minutes} minutes
          </Text>
          <Text style={styles.lead}>
            {WAYS[step.way].rule(step.count)} Adds {step.minutes} minutes now; your battery still refills at {clockLabel(settings.rechargeMinute)}.
          </Text>
        </View>
        <WayScreen step={step} onDone={earn} />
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

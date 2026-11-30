import { useEffect, useRef, useState } from 'react';
import { AppState, StyleSheet, Text, View } from 'react-native';

import { clockLabel } from '@/domain/day';
import { pauseClock, pauseLeft, pauseSpoken } from '@/domain/pause';
import { amountWords } from '@/domain/ways';
import { c, display } from '@/ui/theme';
import { useDay } from '@/ui/useDay';

import { WayHeader } from './parts';
import type { WayScreenProps } from './types';

// A pause as a way to unlock (Pro): nothing to do but wait, a minute longer
// each time (src/domain/pause.ts). It runs by the clock from the moment the
// screen opens, so the phone can be put down or locked while it does. The
// time is given when the pause is over and the screen is being looked at:
// a phone left lying for an hour starts its minutes on coming back.

export function PauseWay({ step, title, onDone }: WayScreenProps) {
  const { settings, accent } = useDay();
  const [startedAt] = useState(() => Date.now());
  const [left, setLeft] = useState(() => step.count * 60);
  const over = useRef(false);

  useEffect(() => {
    const look = () => {
      const next = pauseLeft(step.count, startedAt, Date.now());
      setLeft(next);
      if (next > 0 || over.current) return;
      over.current = true;
      onDone();
    };
    const timer = setInterval(look, 500);
    // Timers stop while the app is out of sight; on coming back, look at once.
    const sub = AppState.addEventListener('change', (state) => {
      if (state === 'active') look();
    });
    return () => {
      clearInterval(timer);
      sub.remove();
    };
  }, [step.count, startedAt, onDone]);

  const whole = step.count * 60;
  const amount = amountWords(step);
  return (
    <>
      <WayHeader title={title} lead={`${amount.charAt(0).toUpperCase()}${amount.slice(1)}, then ${step.minutes} more minutes. Your battery still refills at ${clockLabel(settings.rechargeMinute)}.`} />

      <View accessible accessibilityRole="timer" accessibilityLabel={`${pauseSpoken(left)} left`} style={{ gap: 14 }}>
        <Text numberOfLines={1} adjustsFontSizeToFit style={styles.clock}>
          {pauseClock(left)}
        </Text>
        <View style={{ height: 8, borderRadius: 4, backgroundColor: c.raised, overflow: 'hidden' }}>
          <View style={{ width: `${((whole - left) / whole) * 100}%`, height: 8, borderRadius: 4, backgroundColor: accent }} />
        </View>
      </View>

      <Text style={styles.hint}>Put your phone down if you like. The pause keeps running.</Text>
    </>
  );
}

const styles = StyleSheet.create({
  clock: { fontFamily: display.bold, fontSize: 120, lineHeight: 120, letterSpacing: -5, color: c.ink, fontVariant: ['tabular-nums'] },
  hint: { fontFamily: display.semi, fontSize: 22, lineHeight: 28, color: c.ink },
});

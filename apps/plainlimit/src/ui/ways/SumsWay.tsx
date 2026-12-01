import { useState } from 'react';
import { StyleSheet, Text, TextInput, View } from 'react-native';

import { clockLabel } from '@/domain/day';
import { sumLevelFor } from '@/domain/pro';
import { makeRandom, makeSums, type Sum } from '@/domain/puzzle';
import { amountWords } from '@/domain/ways';
import { store } from '@/state/store';
import { BigButton } from '@/ui/kit';
import { c, display } from '@/ui/theme';
import { useDay } from '@/ui/useDay';
import { useSumEntry } from '@/ui/useSumEntry';

import { WayHeader } from './parts';
import type { WayScreenProps } from './types';

// Sums, the first way to unlock and the default: a few of them, typed in one
// after another. Each right answer moves on by itself; the last one is done.

export function SumsWay({ step, title, onDone, lead }: WayScreenProps) {
  const { settings, accent } = useDay();
  // The sums are fixed when the screen opens.
  const [sums] = useState<Sum[]>(() => makeSums(step.count, makeRandom(Date.now()), sumLevelFor(settings, store.hasPro())));
  const [at, setAt] = useState(0);

  const sum = sums[Math.min(at, sums.length - 1)];
  const entry = useSumEntry(sum, () => {
    if (at + 1 < sums.length) {
      setAt(at + 1);
      return;
    }
    onDone();
  });

  return (
    <>
      <WayHeader title={title} lead={lead ?? `${amountWords(step)}, no skipping. Adds ${step.minutes} minutes now; your battery still refills at ${clockLabel(settings.rechargeMinute)}.`} />

      <View style={{ flexDirection: 'row', alignItems: 'center', gap: 10 }}>
        {sums.length <= 7 ? (
          <View style={{ flexDirection: 'row', gap: 6 }}>
            {sums.map((_, i) => (
              <View key={i} style={{ width: sums.length > 5 ? 22 : 34, height: 8, borderRadius: 4, backgroundColor: i < at ? accent : i === at ? c.ink : c.raised }} />
            ))}
          </View>
        ) : (
          // From the fourth unlock on there are 10, 13, 16... sums: one bar, filling.
          <View style={{ width: 150, height: 8, borderRadius: 4, backgroundColor: c.raised, overflow: 'hidden' }}>
            <View style={{ width: `${(at / sums.length) * 100}%`, height: 8, borderRadius: 4, backgroundColor: accent }} />
          </View>
        )}
        <Text style={styles.count}>
          Sum {at + 1} of {sums.length}
        </Text>
      </View>

      <Text accessibilityLabel={`${sum.a} plus ${sum.b}`} numberOfLines={1} adjustsFontSizeToFit style={styles.sum}>
        {sum.a} + {sum.b}
      </Text>

      <View style={{ gap: 8 }}>
        <Text nativeID="answer-label" style={styles.fieldLabel}>
          Your answer
        </Text>
        <TextInput
          accessibilityLabelledBy="answer-label"
          aria-labelledby="answer-label"
          value={entry.typed}
          onChangeText={entry.type}
          onSubmitEditing={entry.submit}
          keyboardType="number-pad"
          inputMode="numeric"
          autoFocus
          style={[styles.input, entry.wrong ? { borderColor: '#F0A08C' } : null]}
        />
        {entry.wrong ? (
          <Text accessibilityLiveRegion="polite" style={styles.wrong}>
            Not {entry.wrong}. Try again.
          </Text>
        ) : null}
      </View>

      <BigButton label="Check" onPress={entry.submit} />
    </>
  );
}

const styles = StyleSheet.create({
  count: { fontSize: 14, fontWeight: '600', color: c.ink3 },
  sum: { fontFamily: display.bold, fontSize: 88, lineHeight: 90, letterSpacing: -3.5, color: c.ink },
  fieldLabel: { fontSize: 14, fontWeight: '600', color: c.ink3 },
  input: { height: 64, borderRadius: 18, borderWidth: 2, borderColor: c.outline, backgroundColor: c.card, color: c.ink, paddingHorizontal: 18, fontSize: 28, fontWeight: '600' },
  wrong: { fontSize: 15, color: '#F0A08C' },
});

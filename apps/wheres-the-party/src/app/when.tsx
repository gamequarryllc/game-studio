import { useRouter } from 'expo-router';
import { useRef, useState } from 'react';
import { ScrollView, type ScrollViewInstance, StyleSheet, Text, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { nights, rangeLabel } from '@/domain/weeks';
import { selection, useSelection } from '@/state/selection';
import { Calendar } from '@/ui/Calendar';
import { Button, PAD } from '@/ui/kit';
import { HAIRLINE, type, useTheme } from '@/ui/theme';

// Pick the dates you're free. Each day carries a bar for how busy it is.

export default function When() {
  const { c } = useTheme();
  const insets = useSafeAreaInsets();
  const router = useRouter();
  const current = useSelection();
  const [start, setStart] = useState(current.start);
  const [end, setEnd] = useState<string | null>(current.end);

  // Open on the month your dates are in, not on February.
  const scroller = useRef<ScrollViewInstance>(null);
  const [openMonth] = useState(() => Number(current.start.slice(5, 7)));
  const scrolled = useRef(false);
  const onMonthLayout = (m: number, y: number) => {
    if (m !== openMonth || scrolled.current) return;
    scrolled.current = true;
    scroller.current?.scrollTo({ y: Math.max(0, y - 8), animated: false });
  };

  const pick = (day: string) => {
    if (end === null && day >= start) setEnd(day);
    else {
      setStart(day);
      setEnd(null);
    }
  };

  const summary = end ? `${rangeLabel(start, end)}  ·  ${nights(start, end) === 0 ? 'day trip' : `${nights(start, end)} nights`}` : `${rangeLabel(start, start)}  ·  now pick the last day`;

  return (
    <View style={{ flex: 1, backgroundColor: c.page }}>
      <View style={[styles.legend, { borderBottomColor: c.rule }]}>
        {[
          ['Packed', c.packed],
          ['Busy', c.busy],
        ].map(([label, color]) => (
          <View key={label} style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
            <View style={{ width: 14, height: 4, borderRadius: 2, backgroundColor: color }} />
            <Text style={[type.caption, { color: c.ink2 }]}>{label}</Text>
          </View>
        ))}
      </View>
      <ScrollView ref={scroller} contentContainerStyle={{ padding: PAD - 8, paddingTop: 16, paddingBottom: 140 }}>
        <Calendar start={start} end={end} onPick={pick} onMonthLayout={onMonthLayout} />
      </ScrollView>
      <View style={[styles.foot, { backgroundColor: c.glass, borderTopColor: c.rule, paddingBottom: insets.bottom + 14 }]}>
        <Text testID="when-summary" style={[type.subhead, { color: c.ink, flex: 1 }]} numberOfLines={2}>
          {summary}
        </Text>
        <Button
          testID="when-done"
          label="Show places"
          onPress={() => {
            selection.set({ start, end: end ?? start });
            router.back();
          }}
        />
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  legend: { flexDirection: 'row', gap: 18, justifyContent: 'center', paddingVertical: 10, borderBottomWidth: HAIRLINE },
  foot: { position: 'absolute', left: 0, right: 0, bottom: 0, flexDirection: 'row', alignItems: 'center', gap: 14, paddingHorizontal: PAD, paddingTop: 14, borderTopWidth: HAIRLINE },
});

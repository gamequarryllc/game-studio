import { useEffect, useMemo, useRef } from 'react';
import { Pressable, ScrollView, StyleSheet, Text, View, type ScrollViewInstance } from 'react-native';

import { DESTINATIONS, PERIODS } from '@/domain/dataset';
import { weekHeat } from '@/domain/rank';
import { seasonWeeks, shortDate } from '@/domain/weeks';
import { tap } from '@/platform/haptics';

import { type, useTheme } from './theme';

// The season as a row of bars, one per week, as tall as the week is lively.
// It reads like a tide chart: the spring-break swell in March, festival
// spikes, the long summer plateau. Tap a bar to pick that week.

const COL = 46;
const MAX_BAR = 54;

export function WeekStrip({ week, onPick }: { week: string; onPick: (w: string) => void }) {
  const { c } = useTheme();
  const scroller = useRef<ScrollViewInstance>(null);
  const weeks = useMemo(() => seasonWeeks(), []);
  const heat = useMemo(() => {
    const raw = weeks.map((w) => weekHeat(DESTINATIONS, PERIODS, w));
    const max = Math.max(...raw, 1);
    return raw.map((h) => h / max);
  }, [weeks]);

  const index = weeks.indexOf(week);
  useEffect(() => {
    if (index >= 0) scroller.current?.scrollTo({ x: Math.max(0, index * COL - COL * 3), animated: false });
    // Only on first show; after that the person scrolls it.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  return (
    <ScrollView ref={scroller} horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ paddingHorizontal: 14 }} testID="week-strip">
      {weeks.map((w, i) => {
        const selected = w === week;
        const h = heat[i];
        const color = h > 0.75 ? c.packed : h > 0.45 ? c.busy : c.buzz;
        const month = shortDate(w).split(' ')[0];
        const newMonth = i === 0 || w.slice(5, 7) !== weeks[i - 1].slice(5, 7);
        return (
          <Pressable
            key={w}
            testID={`week-${w}`}
            accessibilityRole="button"
            accessibilityLabel={`Week of ${shortDate(w)}`}
            accessibilityState={{ selected }}
            onPress={() => {
              tap();
              onPick(w);
            }}
            style={styles.col}>
            <View style={[styles.track, selected && { backgroundColor: c.sunk }]}>
              <View style={{ height: 6 + h * MAX_BAR, width: 16, borderRadius: 4, backgroundColor: color, opacity: selected ? 1 : 0.8 }} />
            </View>
            <Text style={[type.caption, { color: selected ? c.ink : c.ink3, fontWeight: selected ? '700' : '400', marginTop: 5 }]}>{Number(w.slice(8, 10))}</Text>
            <Text style={[type.caption, { color: c.ink2, fontWeight: '600', height: 16 }]}>{newMonth ? month : ''}</Text>
          </Pressable>
        );
      })}
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  col: { width: COL, alignItems: 'center' },
  track: { height: MAX_BAR + 16, width: 36, borderRadius: 8, alignItems: 'center', justifyContent: 'flex-end', paddingBottom: 5 },
});

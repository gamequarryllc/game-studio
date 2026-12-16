import { useMemo } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';

import { DESTINATIONS, PERIODS } from '@/domain/dataset';
import { heatByDay } from '@/domain/rank';
import { CAL_FIRST, CAL_LAST, daysBetween, monthGrid, MONTH_NAMES } from '@/domain/weeks';
import { tap } from '@/platform/haptics';

import { type, useTheme } from './theme';

// Months February to August, each day shaded by how busy the country is that
// day, so the spring-break swell and the festival weekends stand out before
// you pick anything. Tap a start day, then an end day.

const WEEKDAYS = ['S', 'M', 'T', 'W', 'T', 'F', 'S'];
const MONTHS = [2, 3, 4, 5, 6, 7, 8];

let cachedHeat: Map<string, number> | null = null;
function heat(): Map<string, number> {
  if (!cachedHeat) cachedHeat = heatByDay(DESTINATIONS, PERIODS, daysBetween(CAL_FIRST, CAL_LAST));
  return cachedHeat;
}

export function Calendar({
  start,
  end,
  onPick,
  onMonthLayout,
}: {
  start: string;
  end: string | null;
  onPick: (day: string) => void;
  /** Where each month starts, so the picker can open on your month. */
  onMonthLayout?: (month: number, y: number) => void;
}) {
  const { c } = useTheme();
  const levels = useMemo(() => heat(), []);
  return (
    <View>
      {MONTHS.map((m) => (
        <View key={m} style={{ marginBottom: 22 }} testID={`month-${m}`} onLayout={(e) => onMonthLayout?.(m, e.nativeEvent.layout.y)}>
          <Text style={[type.heading, { color: c.ink, marginBottom: 8, marginLeft: 4 }]}>{`${MONTH_NAMES[m - 1]} 2027`}</Text>
          <View style={styles.row}>
            {WEEKDAYS.map((w, i) => (
              <Text key={i} style={[type.caption, styles.cell, { color: c.ink3, height: 18 }]}>
                {w}
              </Text>
            ))}
          </View>
          {monthGrid(2027, m).map((row, r) => (
            <View key={r} style={styles.row}>
              {row.map((day, i) => {
                if (!day) return <View key={i} style={styles.cell} />;
                const h = levels.get(day) ?? 0;
                const isEnd = day === start || day === end;
                const inside = end !== null && day > start && day < end;
                // Only busy days get a bar, so the bars mean something.
                const color = h > 0.7 ? c.packed : h > 0.4 ? c.busy : null;
                return (
                  <Pressable
                    key={day}
                    testID={`day-${day}`}
                    accessibilityRole="button"
                    accessibilityState={{ selected: isEnd || inside }}
                    onPress={() => {
                      tap();
                      onPick(day);
                    }}
                    style={styles.cell}>
                    {inside ? <View style={[styles.band, { backgroundColor: c.sunk }]} /> : null}
                    <View style={[styles.day, isEnd && { backgroundColor: c.ink }]}>
                      <Text style={[type.subhead, { color: isEnd ? c.page : c.ink, fontWeight: isEnd ? '700' : '500' }]}>{Number(day.slice(8, 10))}</Text>
                      <View style={[styles.heat, { backgroundColor: color ?? 'transparent', width: 6 + 16 * h, opacity: isEnd ? 0.95 : 0.85 }]} />
                    </View>
                  </Pressable>
                );
              })}
            </View>
          ))}
        </View>
      ))}
    </View>
  );
}

const styles = StyleSheet.create({
  row: { flexDirection: 'row' },
  cell: { flex: 1, height: 48, alignItems: 'center', justifyContent: 'center', textAlign: 'center' },
  band: { position: 'absolute', left: 0, right: 0, top: 4, bottom: 4 },
  day: { width: 42, height: 42, borderRadius: 21, alignItems: 'center', justifyContent: 'center', gap: 3 },
  heat: { height: 3, borderRadius: 2 },
});

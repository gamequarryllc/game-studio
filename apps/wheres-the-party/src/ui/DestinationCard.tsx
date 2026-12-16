import { Pressable, StyleSheet, Text, View } from 'react-native';

import type { Ranked } from '@/domain/rank';
import { isCollegeSpringBreak, schoolsOff } from '@/domain/schools';
import type { IntentLevel } from '@/domain/types';
import { rangeLabel } from '@/domain/weeks';
import { tap } from '@/platform/haptics';

import { TierTag } from './kit';
import { heatColor, type, useTheme } from './theme';

export const LEVEL_LABEL: Record<IntentLevel, string> = { interested: 'Interested', planning: 'Planning', going: 'Going' };

/**
 * A card in the row along the bottom of the map: its rank (the same number as
 * its pin), the place, and the one reason that matters most for your dates.
 */
export function DestinationCard({
  ranked,
  place,
  total,
  mine,
  width,
  start,
  end,
  onPress,
}: {
  ranked: Ranked;
  place: number;
  total: number;
  mine?: IntentLevel;
  width: number;
  start: string;
  end: string;
  onPress: () => void;
}) {
  const { c } = useTheme();
  const [top, ...rest] = ranked.reasons;
  const heat = heatColor(ranked.tier, c);
  const off = isCollegeSpringBreak(top.period.id) ? schoolsOff(start, end).length : 0;
  const detail = off > 0 ? `${off} ${off === 1 ? 'school' : 'schools'} off` : rangeLabel(top.period.start, top.period.end);
  return (
    <Pressable
      testID={`card-${ranked.destination.id}`}
      accessibilityRole="button"
      accessibilityLabel={`Number ${place}, ${ranked.destination.name}. ${top.period.name}.`}
      onPress={() => {
        tap();
        onPress();
      }}
      style={({ pressed }) => [styles.card, { width, backgroundColor: c.card, shadowColor: c.shadow, transform: [{ scale: pressed ? 0.98 : 1 }] }]}>
      <View style={styles.head}>
        <View style={[styles.rank, { backgroundColor: heat }]}>
          <Text style={[type.label, { color: c.onHeat }]}>{place}</Text>
        </View>
        <View style={{ flex: 1 }}>
          <Text style={[type.displaySmall, { color: c.ink }]} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.75}>
            {ranked.destination.name}
          </Text>
          <View style={styles.sub}>
            <TierTag tier={ranked.tier} />
            <Text style={[type.footnote, { color: c.ink2 }]}>{ranked.destination.state}</Text>
          </View>
        </View>
      </View>
      <View style={[styles.reason, { borderTopColor: c.rule }]}>
        <Text style={[type.subhead, { color: c.ink, flexShrink: 1 }]} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.85}>
          {top.period.name}
          <Text style={{ color: c.ink2 }}>{`  ·  ${detail}`}</Text>
        </Text>
      </View>
      <View style={styles.foot}>
        <Text style={[type.caption, { color: c.ink3 }]}>{`${place} of ${total}${rest.length > 0 ? `  ·  +${rest.length} more ${rest.length === 1 ? 'reason' : 'reasons'}` : ''}`}</Text>
        {mine ? <Text style={[type.caption, { color: c.packed, fontWeight: '700' }]}>{`You: ${LEVEL_LABEL[mine]}`}</Text> : null}
      </View>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  card: { borderRadius: 20, padding: 16, shadowOpacity: 0.16, shadowRadius: 14, shadowOffset: { width: 0, height: 6 }, elevation: 6 },
  head: { flexDirection: 'row', alignItems: 'flex-start', gap: 12 },
  sub: { flexDirection: 'row', alignItems: 'center', gap: 8, marginTop: 4 },
  rank: { marginTop: 3, width: 30, height: 30, borderRadius: 15, alignItems: 'center', justifyContent: 'center' },
  reason: { marginTop: 12, paddingTop: 10, borderTopWidth: StyleSheet.hairlineWidth },
  foot: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', marginTop: 4 },
});

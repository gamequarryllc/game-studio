import { Pressable, StyleSheet, Text, View } from 'react-native';

import type { Ranked } from '@/domain/rank';
import type { IntentLevel } from '@/domain/types';
import { rangeLabel } from '@/domain/weeks';
import { tap } from '@/platform/haptics';

import { CertaintyTag, TierTag } from './kit';
import { type, useTheme } from './theme';

export const LEVEL_LABEL: Record<IntentLevel, string> = { interested: 'Interested', planning: 'Planning', going: 'Going' };

/** A card in the row along the bottom of the map. */
export function DestinationCard({ ranked, place, mine, width, onPress }: { ranked: Ranked; place: number; mine?: IntentLevel; width: number; onPress: () => void }) {
  const { c } = useTheme();
  const [top, ...rest] = ranked.reasons;
  return (
    <Pressable
      testID={`card-${ranked.destination.id}`}
      accessibilityRole="button"
      onPress={() => {
        tap();
        onPress();
      }}
      style={({ pressed }) => [styles.card, { width, backgroundColor: c.card, shadowColor: c.shadow, transform: [{ scale: pressed ? 0.98 : 1 }] }]}>
      <View style={styles.head}>
        <Text style={[type.label, { color: c.ink3 }]}>{`No. ${place}`}</Text>
        <TierTag tier={ranked.tier} />
      </View>
      <Text style={[type.displaySmall, { color: c.ink, marginTop: 2 }]} numberOfLines={1}>
        {ranked.destination.name}
      </Text>
      <Text style={[type.subhead, { color: c.ink, marginTop: 4 }]} numberOfLines={1}>
        {top.period.name}
        <Text style={{ color: c.ink2 }}>{`  ${rangeLabel(top.period.start, top.period.end)}`}</Text>
      </Text>
      <View style={styles.foot}>
        <CertaintyTag certainty={top.period.certainty} />
        {rest.length > 0 ? <Text style={[type.caption, { color: c.ink2 }]}>{`+${rest.length} more`}</Text> : null}
        {mine ? <Text style={[type.caption, { color: c.packed, fontWeight: '700', marginLeft: 'auto' }]}>{`You: ${LEVEL_LABEL[mine]}`}</Text> : null}
      </View>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  card: { borderRadius: 18, padding: 16, shadowOpacity: 0.16, shadowRadius: 14, shadowOffset: { width: 0, height: 6 }, elevation: 6 },
  head: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  foot: { flexDirection: 'row', alignItems: 'center', gap: 8, marginTop: 10 },
});

import { Pressable, StyleSheet, Text, View } from 'react-native';

import type { Ranked } from '@/domain/rank';
import type { IntentLevel } from '@/domain/types';
import { rangeLabel } from '@/domain/weeks';
import { tap } from '@/platform/haptics';

import { CertaintyTag, PAD, TierTag } from './kit';
import { HAIRLINE, type, useTheme } from './theme';

export const LEVEL_LABEL: Record<IntentLevel, string> = { interested: 'Interested', planning: 'Planning', going: 'Going' };

export function DestinationCard({ ranked, place, mine, onPress }: { ranked: Ranked; place: number; mine?: IntentLevel; onPress: () => void }) {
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
      style={({ pressed }) => [styles.card, { borderBottomColor: c.rule, opacity: pressed ? 0.6 : 1 }]}>
      <Text style={[type.displaySmall, styles.place, { color: c.ink3 }]}>{place}</Text>
      <View style={{ flex: 1, minWidth: 0 }}>
        <View style={styles.head}>
          <Text style={[type.heading, { color: c.ink, flexShrink: 1 }]} numberOfLines={2}>
            {ranked.destination.name}
            <Text style={[type.subhead, { color: c.ink3 }]}>{`  ${ranked.destination.state}`}</Text>
          </Text>
          <TierTag tier={ranked.tier} />
        </View>
        <Text style={[type.subhead, { color: c.ink, marginTop: 6 }]} numberOfLines={2}>
          {top.period.name}
          <Text style={{ color: c.ink2 }}>{`, ${rangeLabel(top.period.start, top.period.end)}`}</Text>
        </Text>
        <View style={styles.foot}>
          <CertaintyTag certainty={top.period.certainty} />
          {rest.length > 0 ? <Text style={[type.caption, { color: c.ink2 }]}>{rest.length === 1 ? `Also: ${rest[0].period.name}` : `And ${rest.length} more reasons`}</Text> : null}
          {mine ? <Text style={[type.caption, { color: c.packed, fontWeight: '700', marginLeft: 'auto' }]}>{`You: ${LEVEL_LABEL[mine]}`}</Text> : null}
        </View>
      </View>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  card: { flexDirection: 'row', paddingHorizontal: PAD, paddingVertical: 16, borderBottomWidth: HAIRLINE, gap: 12 },
  place: { width: 28, textAlign: 'right' },
  head: { flexDirection: 'row', alignItems: 'flex-start', justifyContent: 'space-between', gap: 10 },
  foot: { flexDirection: 'row', alignItems: 'center', gap: 8, marginTop: 8, flexWrap: 'wrap' },
});

import { Pressable, StyleSheet, Text, View } from 'react-native';

import { TIER_LABEL, type Ranked } from '@/domain/rank';
import { isCollegeSpringBreak, schoolsOff } from '@/domain/schools';
import type { IntentLevel } from '@/domain/types';
import { rangeLabel } from '@/domain/weeks';
import { tap } from '@/platform/haptics';

import { PlaceImage } from './PlaceImage';
import { LEVEL_LABEL } from './DestinationCard';
import { Icon } from './Icon';
import { heatColor, type, useTheme } from './theme';

/**
 * A place in the Explore list, laid out like a stay listing: a big cover with
 * its heat and a heart on it, then the name, why it's busy, and the detail.
 */
export function PlaceCard({
  ranked,
  place,
  saved,
  mine,
  crowd,
  start,
  end,
  onPress,
  onToggleSave,
}: {
  ranked: Ranked;
  place: number;
  saved: boolean;
  mine?: IntentLevel;
  crowd?: string | null;
  start: string;
  end: string;
  onPress: () => void;
  onToggleSave: () => void;
}) {
  const { c } = useTheme();
  const d = ranked.destination;
  const [top, ...rest] = ranked.reasons;
  const off = isCollegeSpringBreak(top.period.id) ? schoolsOff(start, end).length : 0;
  const detail = off > 0 ? `${off} ${off === 1 ? 'school' : 'schools'} on break` : rangeLabel(top.period.start, top.period.end);
  const more = rest.length > 0 ? `  ·  +${rest.length} more` : '';
  return (
    <Pressable
      testID={`place-${d.id}`}
      accessibilityRole="button"
      accessibilityLabel={`Number ${place}, ${d.name}, ${d.state}. ${TIER_LABEL[ranked.tier]}. ${top.period.name}.`}
      onPress={() => {
        tap();
        onPress();
      }}
      style={({ pressed }) => ({ opacity: pressed ? 0.9 : 1, transform: [{ scale: pressed ? 0.99 : 1 }] })}>
      <View style={[styles.photo, { backgroundColor: c.sunk }]}>
        <PlaceImage destination={d} style={StyleSheet.absoluteFill} />
        <View style={[styles.badge, { backgroundColor: c.card }]}>
          <View style={[styles.dot, { backgroundColor: heatColor(ranked.tier, c) }]} />
          <Text style={[type.footnote, { color: c.ink, fontWeight: '700' }]}>{TIER_LABEL[ranked.tier]}</Text>
        </View>
        <Pressable
          testID={`heart-${d.id}`}
          accessibilityRole="button"
          accessibilityLabel={saved ? `Remove ${d.name} from saved` : `Save ${d.name}`}
          hitSlop={10}
          onPress={() => {
            tap();
            onToggleSave();
          }}
          style={[styles.heart, { backgroundColor: 'rgba(255,255,255,0.92)' }]}>
          <Icon name={saved ? 'heartFill' : 'heart'} size={19} color={saved ? c.packed : '#14213D'} />
        </Pressable>
        {mine ? (
          <View style={[styles.mine, { backgroundColor: c.packed }]}>
            <Text style={[type.caption, { color: '#FFFFFF', fontWeight: '700' }]}>{`You: ${LEVEL_LABEL[mine]}`}</Text>
          </View>
        ) : null}
      </View>
      <View style={styles.text}>
        <View style={styles.titleRow}>
          <Text style={[type.title, { color: c.ink, flex: 1 }]} numberOfLines={1}>
            {`${d.name}, ${d.state}`}
          </Text>
          <Text style={[type.subhead, { color: c.ink, fontWeight: '600' }]}>{`#${place}`}</Text>
        </View>
        <Text style={[type.subhead, { color: c.ink2 }]} numberOfLines={1}>
          {top.period.name}
          {more}
        </Text>
        <View style={styles.detailRow}>
          {off > 0 ? <Icon name="school" size={14} color={c.ink2} /> : null}
          <Text style={[type.subhead, { color: c.ink2 }]} numberOfLines={1}>
            {detail}
          </Text>
        </View>
        {crowd ? (
          <View style={styles.detailRow} testID={`crowd-${d.id}`}>
            <Icon name="people" size={14} color={c.packed} />
            <Text style={[type.subhead, { color: c.ink, fontWeight: '600' }]}>{crowd}</Text>
          </View>
        ) : null}
      </View>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  photo: { aspectRatio: 1.12, borderRadius: 16, overflow: 'hidden' },
  badge: { position: 'absolute', top: 14, left: 14, flexDirection: 'row', alignItems: 'center', gap: 6, paddingHorizontal: 11, paddingVertical: 6, borderRadius: 999, shadowColor: '#000', shadowOpacity: 0.12, shadowRadius: 6, shadowOffset: { width: 0, height: 2 } },
  dot: { width: 8, height: 8, borderRadius: 4 },
  heart: { position: 'absolute', top: 12, right: 12, width: 36, height: 36, borderRadius: 18, alignItems: 'center', justifyContent: 'center' },
  mine: { position: 'absolute', bottom: 12, left: 14, paddingHorizontal: 9, paddingVertical: 4, borderRadius: 999 },
  text: { paddingTop: 10, gap: 2 },
  titleRow: { flexDirection: 'row', alignItems: 'center', gap: 10 },
  detailRow: { flexDirection: 'row', alignItems: 'center', gap: 5 },
});

import { Pressable, StyleSheet, Text, View } from 'react-native';

import { CATEGORY_INFO } from '@/domain/categories';
import { endOf, shortWhen } from '@/domain/time';
import type { Event } from '@/domain/types';
import { tap } from '@/platform/haptics';

import { CategoryIcon } from './Icon';
import { catColor, HAIRLINE, type, useTheme } from './theme';

// One line of a listing: the time set in the left column like a weekly's
// events page, then the name, the place and the kind.

export function EventRow({ event, now, onPress, last, testID }: { event: Event; now: number; onPress: () => void; last?: boolean; testID?: string }) {
  const { c, dark } = useTheme();
  const ink = catColor(event.category, dark);
  const live = event.start <= now && endOf(event) > now;
  const time = shortWhen(event, now);
  const [day, ...rest] = time.split(' ');
  const twoLine = /^(Mon|Tue|Wed|Thu|Fri|Sat|Sun)$/.test(day);
  return (
    <Pressable
      testID={testID}
      accessibilityRole="button"
      accessibilityLabel={`${event.title}, ${time}, ${event.venue || event.address}`}
      onPress={() => {
        tap();
        onPress();
      }}
      style={({ pressed }) => [styles.row, !last && { borderBottomWidth: HAIRLINE, borderBottomColor: c.rule }, { opacity: pressed ? 0.6 : 1 }]}>
      <View style={styles.timeCol}>
        {live ? (
          <View style={[styles.live, { backgroundColor: c.marquee }]}>
            <Text style={[type.stamp, { color: c.onMarquee, fontSize: 13 }]}>Now</Text>
          </View>
        ) : twoLine ? (
          <>
            <Text style={[type.stamp, { color: c.ink3, fontSize: 12, lineHeight: 13 }]}>{day}</Text>
            <Text style={[styles.time, { color: c.ink }]}>{rest.join(' ')}</Text>
          </>
        ) : (
          <Text style={[styles.time, { color: c.ink }]}>{time}</Text>
        )}
      </View>
      <View style={{ flex: 1, minWidth: 0 }}>
        <Text style={[type.title, { color: c.ink }]} numberOfLines={2}>
          {event.title}
        </Text>
        <View style={styles.meta}>
          <CategoryIcon category={event.category} size={12} color={ink} />
          <Text style={[type.footnote, { color: c.ink2, flexShrink: 1 }]} numberOfLines={1}>
            {[event.venue || event.address, event.price].filter(Boolean).join(' · ') || CATEGORY_INFO[event.category].label}
          </Text>
        </View>
      </View>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  row: { flexDirection: 'row', alignItems: 'flex-start', gap: 12, paddingVertical: 11 },
  timeCol: { width: 62, paddingTop: 1 },
  time: { fontFamily: 'BigShouldersDisplay_800ExtraBold', fontSize: 19, lineHeight: 21, letterSpacing: 0.3 },
  live: { alignSelf: 'flex-start', paddingHorizontal: 7, paddingVertical: 2, borderRadius: 4 },
  meta: { flexDirection: 'row', alignItems: 'center', gap: 5, marginTop: 2 },
});

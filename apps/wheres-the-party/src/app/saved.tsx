import { useRouter } from 'expo-router';
import { Pressable, ScrollView, StyleSheet, Text, useWindowDimensions, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { destination } from '@/domain/dataset';
import { addDays, rangeLabel } from '@/domain/weeks';
import { tap } from '@/platform/haptics';
import { useDoc } from '@/state/store';
import { PlaceImage } from '@/ui/PlaceImage';
import { LEVEL_LABEL } from '@/ui/DestinationCard';
import { PAD, Row, SectionTitle } from '@/ui/kit';
import { HAIRLINE, type, useTheme } from '@/ui/theme';

// Your trips (weeks you said Interested, Planning or Going) as a list with
// their covers, and the places you hearted as a grid.

export default function Saved() {
  const { c } = useTheme();
  const insets = useSafeAreaInsets();
  const router = useRouter();
  const doc = useDoc();
  const { width } = useWindowDimensions();
  const tile = (Math.min(width, 560) - PAD * 2 - 14) / 2;
  const trips = Object.entries(doc.intents)
    .map(([key, intent]) => {
      const [id, week] = key.split('|');
      return { key, id, week, intent, dest: destination(id) };
    })
    .filter((t) => t.dest)
    .sort((a, b) => a.week.localeCompare(b.week) || a.dest!.name.localeCompare(b.dest!.name));
  const places = doc.saved.map((id) => destination(id)).filter((d) => d !== undefined);

  return (
    <ScrollView contentInsetAdjustmentBehavior="automatic" style={{ flex: 1, backgroundColor: c.page }} contentContainerStyle={{ paddingBottom: insets.bottom + 40 }}>
      {trips.length === 0 && places.length === 0 ? (
        <View style={{ paddingHorizontal: PAD, marginTop: 12 }} testID="saved-empty">
          <Text style={[type.title, { color: c.ink }]}>Nothing saved yet</Text>
          <Text style={[type.subhead, { color: c.ink2, marginTop: 4 }]}>Tap the heart on a place, or say you’re going, and it shows up here.</Text>
        </View>
      ) : null}
      {trips.length > 0 ? (
        <>
          <SectionTitle style={{ marginTop: 8 }}>Your trips</SectionTitle>
          <View style={{ paddingHorizontal: PAD }}>
            {trips.map((t, i) => (
              <Pressable
                key={t.key}
                testID={`trip-${t.key}`}
                accessibilityRole="button"
                onPress={() => {
                  tap();
                  router.push({ pathname: '/place/[id]', params: { id: t.id, start: t.week, end: addDays(t.week, 6) } });
                }}
                style={({ pressed }) => [styles.trip, i < trips.length - 1 && { borderBottomWidth: HAIRLINE, borderBottomColor: c.rule }, { opacity: pressed ? 0.6 : 1 }]}>
                <View style={[styles.thumb, { backgroundColor: c.sunk }]}>
                  <PlaceImage destination={t.dest!} style={StyleSheet.absoluteFill} />
                </View>
                <View style={{ flex: 1, minWidth: 0 }}>
                  <Text style={[type.title, { color: c.ink }]} numberOfLines={1}>
                    {t.dest!.name}
                  </Text>
                  <Text style={[type.footnote, { color: c.ink2 }]} numberOfLines={1}>
                    {`${rangeLabel(t.week, addDays(t.week, 6))}${t.intent.cell ? '  ·  spot marked' : ''}`}
                  </Text>
                </View>
                <View style={[styles.level, { backgroundColor: t.intent.level === 'going' ? c.packed : c.sunk }]}>
                  <Text style={[type.caption, { color: t.intent.level === 'going' ? '#FFFFFF' : c.ink, fontWeight: '700' }]}>{LEVEL_LABEL[t.intent.level]}</Text>
                </View>
              </Pressable>
            ))}
          </View>
        </>
      ) : null}
      {places.length > 0 ? (
        <>
          <SectionTitle>Hearted places</SectionTitle>
          <View style={[styles.grid, { paddingHorizontal: PAD }]}>
            {places.map((d) => (
              <Pressable
                key={d.id}
                testID={`saved-${d.id}`}
                accessibilityRole="button"
                onPress={() => {
                  tap();
                  router.push({ pathname: '/place/[id]', params: { id: d.id } });
                }}
                style={({ pressed }) => ({ width: tile, opacity: pressed ? 0.8 : 1 })}>
                <View style={[styles.tile, { width: tile, height: tile, backgroundColor: c.sunk }]}>
                  <PlaceImage destination={d} style={StyleSheet.absoluteFill} />
                </View>
                <Text style={[type.title, { color: c.ink, marginTop: 8, fontSize: 15 }]} numberOfLines={1}>
                  {d.short ?? d.name}
                </Text>
                <Text style={[type.footnote, { color: c.ink2 }]}>{d.state}</Text>
              </Pressable>
            ))}
          </View>
        </>
      ) : null}
      <SectionTitle>This app</SectionTitle>
      <View style={{ paddingHorizontal: PAD }}>
        <Row testID="open-about" title="Settings, sources and privacy" last onPress={() => router.push('/about')} />
      </View>
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  trip: { flexDirection: 'row', alignItems: 'center', gap: 14, paddingVertical: 12 },
  thumb: { width: 60, height: 60, borderRadius: 12, overflow: 'hidden' },
  level: { paddingHorizontal: 10, paddingVertical: 5, borderRadius: 999 },
  grid: { flexDirection: 'row', flexWrap: 'wrap', gap: 14, rowGap: 20, maxWidth: 560 },
  tile: { borderRadius: 14, overflow: 'hidden' },
});

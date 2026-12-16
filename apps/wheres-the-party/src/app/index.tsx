import { Redirect, useRouter } from 'expo-router';
import { useMemo, useRef, useState } from 'react';
import { Pressable, ScrollView, type ScrollViewInstance, StyleSheet, Text, useWindowDimensions, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { DESTINATIONS, PERIODS } from '@/domain/dataset';
import { intentKey } from '@/domain/doc';
import { rankRange, type VibeFilter } from '@/domain/rank';
import { nights, rangeLabel, weekStartOf } from '@/domain/weeks';
import { tap } from '@/platform/haptics';
import { selection, useSelection } from '@/state/selection';
import { useDoc } from '@/state/store';
import { DestinationCard } from '@/ui/DestinationCard';
import { DiscoverMap } from '@/ui/DiscoverMap';
import type { DiscoverMapHandle } from '@/ui/discoverTypes';
import { Icon } from '@/ui/Icon';
import { Chip } from '@/ui/kit';
import { heatColor, type, useTheme } from '@/ui/theme';

// Home: the whole map. Your dates float at the top, the places that are busy
// then are labels on the map and cards along the bottom.

const VIBES: { key: VibeFilter; label: string }[] = [
  { key: 'all', label: 'Everything' },
  { key: 'college', label: 'Spring break' },
  { key: 'festival', label: 'Festivals' },
  { key: 'nightlife', label: 'Nightlife' },
  { key: 'sports', label: 'Big games' },
];
// The lower 48, framed so the beaches clear the cards along the bottom.
const US = { lat: 32.5, lng: -96, zoom: 3.6 };

const GAP = 10;
// How many of the top places carry their rank on the map.
const NUMBERED = 8;

export default function Home() {
  const { c } = useTheme();
  const insets = useSafeAreaInsets();
  const router = useRouter();
  const doc = useDoc();
  const { width } = useWindowDimensions();
  const { start, end, vibe } = useSelection();
  const map = useRef<DiscoverMapHandle>(null);
  const list = useRef<ScrollViewInstance>(null);
  // The picked place belongs to one set of dates and filter; new ones clear it.
  const selKey = `${start}|${end}|${vibe}`;
  const [picked, setPicked] = useState<{ key: string; id: string } | null>(null);
  const selectedId = picked?.key === selKey ? picked.id : null;
  const setSelectedId = (id: string) => setPicked({ key: selKey, id });

  const ranked = useMemo(() => rankRange(DESTINATIONS, PERIODS, start, end, vibe), [start, end, vibe]);
  const markers = useMemo(() => {
    // The top places carry their rank, the same number as their card; the one
    // you're looking at also shows its name.
    return ranked.map((r, i) => ({
        id: r.destination.id,
        lat: r.destination.lat,
        lng: r.destination.lng,
        label:
          r.destination.id === selectedId
            ? `${i + 1}  ${r.destination.short ?? r.destination.name}`
            : i < NUMBERED
              ? String(i + 1)
              : undefined,
        color: heatColor(r.tier, c),
        textColor: c.onHeat,
      }));
  }, [ranked, c, selectedId]);

  if (!doc.adult) return <Redirect href="/welcome" />;

  const cardWidth = Math.min(width, 480) - 48;
  const n = nights(start, end);

  const focus = (index: number) => {
    const r = ranked[index];
    if (!r) return;
    setSelectedId(r.destination.id);
    map.current?.flyTo({ lat: r.destination.lat, lng: r.destination.lng, zoom: 5.5 });
  };

  return (
    <View style={{ flex: 1, backgroundColor: c.page }}>
      <DiscoverMap
        ref={map}
        style={StyleSheet.absoluteFill}
        markers={markers}
        selectedId={selectedId}
        initial={US}
        onMarkerPress={(id) => {
          tap();
          const index = ranked.findIndex((r) => r.destination.id === id);
          if (index < 0) return;
          setSelectedId(id);
          list.current?.scrollTo({ x: index * (cardWidth + GAP), animated: true });
        }}
      />

      <View style={[styles.top, { paddingTop: insets.top + 8 }]} pointerEvents="box-none">
        <View style={styles.topRow}>
          <Pressable
            testID="when"
            accessibilityRole="button"
            accessibilityLabel={`Dates: ${rangeLabel(start, end)}. Change`}
            onPress={() => {
              tap();
              router.push('/when');
            }}
            style={({ pressed }) => [styles.when, { backgroundColor: c.card, shadowColor: c.shadow, opacity: pressed ? 0.85 : 1 }]}>
            <Icon name="calendar" size={20} color={c.packed} />
            <View style={{ flex: 1 }}>
              <Text style={[type.caption, { color: c.ink2, fontWeight: '600' }]}>When</Text>
              <Text testID="when-label" style={[type.title, { color: c.ink }]} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.8}>
                {rangeLabel(start, end)}
                <Text style={[type.subhead, { color: c.ink2, fontWeight: '400' }]}>{n > 0 ? `  ·  ${n} nights` : '  ·  one day'}</Text>
              </Text>
            </View>
          </Pressable>
          <Pressable
            testID="open-saved"
            accessibilityRole="button"
            accessibilityLabel="Saved trips"
            onPress={() => {
              tap();
              router.push('/saved');
            }}
            style={({ pressed }) => [styles.round, { backgroundColor: c.card, shadowColor: c.shadow, opacity: pressed ? 0.85 : 1 }]}>
            <Icon name="bookmark" size={20} color={c.ink} />
          </Pressable>
        </View>
        <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ paddingHorizontal: 16, gap: 8 }} style={{ marginTop: 10, flexGrow: 0 }}>
          {VIBES.map((v) => (
            <Chip key={v.key} testID={`vibe-${v.key}`} label={v.label} selected={vibe === v.key} onPress={() => selection.set({ vibe: v.key })} floating />
          ))}
        </ScrollView>
      </View>

      <View style={[styles.bottom, { paddingBottom: insets.bottom + 14 }]} pointerEvents="box-none">
        {ranked.length === 0 ? (
          <View testID="empty" style={[styles.empty, { width: cardWidth, backgroundColor: c.card, shadowColor: c.shadow }]}>
            <Text style={[type.title, { color: c.ink }]}>Nothing like that on these dates</Text>
            <Text style={[type.subhead, { color: c.ink2, marginTop: 4 }]}>Try other dates, or switch to Everything.</Text>
          </View>
        ) : (
          // Keyed by the dates and filter, so new ones start again at the first card.
          <ScrollView
            key={selKey}
            ref={list}
            testID="cards"
            style={{ alignSelf: 'stretch' }}
            horizontal
            showsHorizontalScrollIndicator={false}
            snapToInterval={cardWidth + GAP}
            decelerationRate="fast"
            contentContainerStyle={{ paddingHorizontal: 24, gap: GAP, paddingVertical: 12 }}
            onMomentumScrollEnd={(e) => focus(Math.round(e.nativeEvent.contentOffset.x / (cardWidth + GAP)))}>
            {ranked.map((item, index) => (
              <DestinationCard
                key={item.destination.id}
                ranked={item}
                place={index + 1}
                total={ranked.length}
                width={cardWidth}
                start={start}
                end={end}
                mine={doc.intents[intentKey(item.destination.id, weekStartOf(start))]?.level}
                onPress={() => router.push({ pathname: '/place/[id]', params: { id: item.destination.id, start, end } })}
              />
            ))}
          </ScrollView>
        )}
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  top: { position: 'absolute', left: 0, right: 0, top: 0 },
  topRow: { flexDirection: 'row', gap: 10, paddingHorizontal: 16 },
  when: { flex: 1, flexDirection: 'row', alignItems: 'center', gap: 12, paddingHorizontal: 16, paddingVertical: 10, borderRadius: 18, shadowOpacity: 0.14, shadowRadius: 12, shadowOffset: { width: 0, height: 4 }, elevation: 5 },
  round: { width: 56, height: 56, borderRadius: 28, alignItems: 'center', justifyContent: 'center', shadowOpacity: 0.14, shadowRadius: 12, shadowOffset: { width: 0, height: 4 }, elevation: 5 },
  bottom: { position: 'absolute', left: 0, right: 0, bottom: 0, alignItems: 'center' },
  empty: { borderRadius: 18, padding: 18, marginBottom: 12, shadowOpacity: 0.16, shadowRadius: 14, shadowOffset: { width: 0, height: 6 } },
});

import { Redirect, useRouter } from 'expo-router';
import { useMemo, useRef, useState } from 'react';
import { Pressable, ScrollView, type ScrollViewInstance, StyleSheet, Text, useWindowDimensions, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { DESTINATIONS, PERIODS } from '@/domain/dataset';
import { intentKey, toggleSaved } from '@/domain/doc';
import { rankRange } from '@/domain/rank';
import { crowdLine, sampleSummary } from '@/domain/social';
import { nights, rangeLabel, weekStartOf } from '@/domain/weeks';
import { tap } from '@/platform/haptics';
import { type KindFilter, selection, useSelection } from '@/state/selection';
import { store, useDoc } from '@/state/store';
import { DestinationCard } from '@/ui/DestinationCard';
import { DiscoverMap } from '@/ui/DiscoverMap';
import type { DiscoverMapHandle } from '@/ui/discoverTypes';
import { Icon, type IconName } from '@/ui/Icon';
import { PlaceCard } from '@/ui/PlaceCard';
import { HAIRLINE, heatColor, type, useTheme } from '@/ui/theme';

// Explore, laid out like a stays app: your dates in the search pill, the
// kinds of place as tabs, then the places ranked for those dates as big
// listings. A floating button swaps the list for the map.

const KINDS: { key: KindFilter; label: string; icon: IconName }[] = [
  { key: 'all', label: 'All', icon: 'grid' },
  { key: 'beach', label: 'Beaches', icon: 'beach' },
  { key: 'city', label: 'Cities', icon: 'city' },
  { key: 'lake', label: 'Lakes', icon: 'lake' },
  { key: 'desert', label: 'Desert', icon: 'desert' },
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
  const { start, end, kind } = useSelection();
  const map = useRef<DiscoverMapHandle>(null);
  const list = useRef<ScrollViewInstance>(null);
  const [mode, setMode] = useState<'list' | 'map'>('list');
  // The picked place belongs to one set of dates and filter; new ones clear it.
  const selKey = `${start}|${end}|${kind}`;
  const [picked, setPicked] = useState<{ key: string; id: string } | null>(null);
  const selectedId = picked?.key === selKey ? picked.id : null;
  const setSelectedId = (id: string) => setPicked({ key: selKey, id });

  const ranked = useMemo(
    () => rankRange(DESTINATIONS, PERIODS, start, end).filter((r) => kind === 'all' || r.destination.setting === kind),
    [start, end, kind],
  );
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
  const week = weekStartOf(start);
  const open = (id: string) => router.push({ pathname: '/place/[id]', params: { id, start, end } });

  const focus = (index: number) => {
    const r = ranked[index];
    if (!r) return;
    setSelectedId(r.destination.id);
    map.current?.flyTo({ lat: r.destination.lat, lng: r.destination.lng, zoom: 5.5 });
  };

  const empty = (
    <View testID="empty" style={styles.emptyBox}>
      <Text style={[type.title, { color: c.ink, textAlign: 'center' }]}>Nothing busy like that on these dates</Text>
      <Text style={[type.subhead, { color: c.ink2, marginTop: 4, textAlign: 'center' }]}>Try other dates, or switch to All.</Text>
    </View>
  );

  return (
    <View style={{ flex: 1, backgroundColor: c.page }}>
      <View style={[styles.header, { paddingTop: insets.top + 8, backgroundColor: c.page, borderBottomColor: c.rule }]}>
        <View style={styles.topRow}>
          <Pressable
            testID="when"
            accessibilityRole="button"
            accessibilityLabel={`Dates: ${rangeLabel(start, end)}. Change`}
            onPress={() => {
              tap();
              router.push('/when');
            }}
            style={({ pressed }) => [styles.search, { backgroundColor: c.card, shadowColor: c.shadow, borderColor: c.glassEdge, opacity: pressed ? 0.85 : 1 }]}>
            <Icon name="search" size={19} color={c.ink} />
            <View style={{ flex: 1, alignItems: 'center', marginRight: 19 }}>
              <Text testID="when-label" style={[type.title, { color: c.ink, fontSize: 15 }]} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.8}>
                {rangeLabel(start, end)}
              </Text>
              <Text style={[type.caption, { color: c.ink2 }]} numberOfLines={1}>
                {`${n > 0 ? `${n} ${n === 1 ? 'night' : 'nights'}` : 'One day'}  ·  ${ranked.length} busy`}
              </Text>
            </View>
          </Pressable>
          <Pressable
            testID="open-saved"
            accessibilityRole="button"
            accessibilityLabel="Saved"
            onPress={() => {
              tap();
              router.push('/saved');
            }}
            style={({ pressed }) => [styles.round, { borderColor: c.rule, backgroundColor: c.card, opacity: pressed ? 0.7 : 1 }]}>
            <Icon name="heart" size={20} color={c.ink} />
          </Pressable>
          <Pressable
            testID="open-settings"
            accessibilityRole="button"
            accessibilityLabel="Settings"
            onPress={() => {
              tap();
              router.push('/about');
            }}
            style={({ pressed }) => [styles.round, { borderColor: c.rule, backgroundColor: c.card, opacity: pressed ? 0.7 : 1 }]}>
            <Icon name="settings" size={20} color={c.ink} />
          </Pressable>
        </View>
        <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.tabs} style={{ flexGrow: 0 }}>
          {KINDS.map((v) => {
            const on = kind === v.key;
            return (
              <Pressable
                key={v.key}
                testID={`kind-${v.key}`}
                accessibilityRole="tab"
                accessibilityState={{ selected: on }}
                onPress={() => {
                  tap();
                  selection.set({ kind: v.key });
                  list.current?.scrollTo({ y: 0, animated: false });
                }}
                style={[styles.tab, { borderBottomColor: on ? c.ink : 'transparent' }]}>
                <Icon name={v.icon} size={22} color={on ? c.ink : c.ink3} />
                <Text style={[type.caption, { color: on ? c.ink : c.ink2, fontWeight: on ? '700' : '500' }]}>{v.label}</Text>
              </Pressable>
            );
          })}
        </ScrollView>
      </View>

      {mode === 'list' ? (
        <ScrollView ref={list} testID="list" style={{ flex: 1 }} contentContainerStyle={[styles.listBody, { paddingBottom: insets.bottom + 96 }]}>
          {doc.sample ? (
            <Pressable testID="sample-banner" accessibilityRole="button" onPress={() => router.push('/about')} style={[styles.sample, { backgroundColor: c.sunk }]}>
              <Icon name="people" size={16} color={c.ink2} />
              <Text style={[type.footnote, { color: c.ink2, flex: 1 }]}>Sample crowd on. Numbers are made up.</Text>
              <Text style={[type.footnote, { color: c.link, fontWeight: '600' }]}>Turn off</Text>
            </Pressable>
          ) : null}
          {ranked.length === 0
            ? empty
            : ranked.map((item, index) => (
                <PlaceCard
                  key={item.destination.id}
                  ranked={item}
                  place={index + 1}
                  start={start}
                  end={end}
                  saved={doc.saved.includes(item.destination.id)}
                  mine={doc.intents[intentKey(item.destination.id, week)]?.level}
                  crowd={doc.sample ? crowdLine(sampleSummary(item.destination, week, item.score)) : null}
                  onPress={() => open(item.destination.id)}
                  onToggleSave={() => store.update((d) => toggleSaved(d, item.destination.id))}
                />
              ))}
        </ScrollView>
      ) : (
        <View style={{ flex: 1 }}>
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
          <View style={[styles.bottom, { paddingBottom: insets.bottom + 76 }]} pointerEvents="box-none">
            {ranked.length === 0 ? (
              <View style={[styles.emptyCard, { width: cardWidth, backgroundColor: c.card, shadowColor: c.shadow }]}>{empty}</View>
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
                    mine={doc.intents[intentKey(item.destination.id, week)]?.level}
                    onPress={() => open(item.destination.id)}
                  />
                ))}
              </ScrollView>
            )}
          </View>
        </View>
      )}

      <View style={[styles.toggleWrap, { bottom: insets.bottom + 20 }]} pointerEvents="box-none">
        <Pressable
          testID="toggle-view"
          accessibilityRole="button"
          accessibilityLabel={mode === 'list' ? 'Show map' : 'Show list'}
          onPress={() => {
            tap();
            setMode(mode === 'list' ? 'map' : 'list');
          }}
          style={({ pressed }) => [styles.toggle, { backgroundColor: c.ink, shadowColor: c.shadow, transform: [{ scale: pressed ? 0.96 : 1 }] }]}>
          <Text style={[type.subhead, { color: c.page, fontWeight: '600' }]}>{mode === 'list' ? 'Map' : 'List'}</Text>
          <Icon name={mode === 'list' ? 'map' : 'list'} size={16} color={c.page} />
        </Pressable>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  header: { borderBottomWidth: HAIRLINE, zIndex: 2 },
  topRow: { flexDirection: 'row', alignItems: 'center', gap: 8, paddingHorizontal: 16 },
  search: { flex: 1, flexDirection: 'row', alignItems: 'center', gap: 10, paddingHorizontal: 14, paddingVertical: 9, borderRadius: 999, borderWidth: HAIRLINE, shadowOpacity: 0.1, shadowRadius: 10, shadowOffset: { width: 0, height: 3 }, elevation: 4 },
  round: { width: 44, height: 44, borderRadius: 22, borderWidth: 1, alignItems: 'center', justifyContent: 'center' },
  tabs: { paddingHorizontal: 20, gap: 26, paddingTop: 14 },
  tab: { alignItems: 'center', gap: 5, paddingBottom: 10, borderBottomWidth: 2 },
  listBody: { paddingHorizontal: 20, paddingTop: 20, gap: 30, maxWidth: 560, width: '100%', alignSelf: 'center' },
  sample: { flexDirection: 'row', alignItems: 'center', gap: 8, paddingHorizontal: 14, paddingVertical: 10, borderRadius: 12, marginBottom: -12 },
  emptyBox: { paddingVertical: 40, paddingHorizontal: 20 },
  emptyCard: { borderRadius: 18, marginBottom: 12, shadowOpacity: 0.16, shadowRadius: 14, shadowOffset: { width: 0, height: 6 } },
  bottom: { position: 'absolute', left: 0, right: 0, bottom: 0, alignItems: 'center' },
  toggleWrap: { position: 'absolute', left: 0, right: 0, alignItems: 'center' },
  toggle: { flexDirection: 'row', alignItems: 'center', gap: 8, paddingHorizontal: 20, paddingVertical: 13, borderRadius: 999, shadowOpacity: 0.25, shadowRadius: 12, shadowOffset: { width: 0, height: 4 }, elevation: 6 },
});

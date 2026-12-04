import { useRouter } from 'expo-router';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { ActivityIndicator, Platform, Pressable, ScrollView, StyleSheet, Text, useWindowDimensions, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { CATEGORY_INFO, CATEGORY_ORDER } from '@/domain/categories';
import { nearestCity } from '@/domain/cities';
import { isSaved, toggleSaved } from '@/domain/doc';
import { movedFar, zoomForLngDelta } from '@/domain/geo';
import { applyFilter, countByCategory, groupPins, inView, oneSpot, type PinSpot } from '@/domain/merge';
import { SAMPLE_CENTRE } from '@/domain/sample';
import { dayChip, nextDays, when, windowFor, type WindowKind } from '@/domain/time';
import type { Camera, Category, Event, Region } from '@/domain/types';
import { describe, locate } from '@/platform/geo';
import { success, tap } from '@/platform/haptics';
import { navigate } from '@/platform/navigate';
import { useNow } from '@/state/clock';
import { events, useEvents } from '@/state/events';
import { onFly, takePending } from '@/state/mapRequest';
import { store, useDoc } from '@/state/store';
import { EventMap } from '@/ui/EventMap';
import { EventRow } from '@/ui/EventRow';
import { Icon } from '@/ui/Icon';
import { Chip, FloatButton, KindTag } from '@/ui/kit';
import type { EventMapHandle, MapPinSpec } from '@/ui/mapTypes';
import { catColor, HAIRLINE, type, useTheme } from '@/ui/theme';

// The map: what's on around wherever the map is, filtered by when and what.
// Moving the map to a new area looks that area up; tapping a pin brings up
// the event with a Navigate button.

const TIME_CHIPS: { kind: WindowKind; label: string }[] = [
  { kind: 'tonight', label: 'Tonight' },
  { kind: 'tomorrow', label: 'Tomorrow' },
  { kind: 'weekend', label: 'This weekend' },
  { kind: 'week', label: 'Next 7 days' },
  { kind: 'day', label: 'Pick a day' },
];

const WINDOW_WORDS: Record<WindowKind, string> = { tonight: 'tonight', tomorrow: 'tomorrow', weekend: 'this weekend', week: 'this week', day: '' };

/** Wider than this (degrees of longitude) the map is showing more than a metro area, and lookups wait for a closer view. */
const MAX_LOOKUP_WIDTH = 1.6;
const US_VIEW: Camera = { lat: 39.5, lng: -98.35, zoom: 3.3 };

export default function MapScreen() {
  const { c, dark } = useTheme();
  const insets = useSafeAreaInsets();
  const router = useRouter();
  const doc = useDoc();
  const ev = useEvents();
  const now = useNow();
  const map = useRef<EventMapHandle>(null);
  const { height: screenH } = useWindowDimensions();

  const [kind, setKind] = useState<WindowKind>('tonight');
  const [day, setDay] = useState<number>(() => nextDays(Date.now(), 1)[0]);
  const [cats, setCats] = useState<Category[]>([]);
  const [region, setRegion] = useState<Region | null>(null);
  const [selected, setSelected] = useState<string | null>(null);
  const [listOpen, setListOpen] = useState(false);
  const [userShown, setUserShown] = useState(false);

  const [initial] = useState<Camera>(() => doc.lastCamera ?? (doc.settings.sample ? SAMPLE_CENTRE : US_VIEW));

  // First time in: go to where the phone is, if it will say.
  useEffect(() => {
    if (store.get().lastCamera) return;
    void locate().then((r) => {
      if (r.ok) {
        setUserShown(true);
        map.current?.flyTo({ lat: r.lat, lng: r.lng, zoom: 13 });
      }
    });
  }, []);

  // A city picked on the Find screen.
  useEffect(() => {
    const go = (cam: Camera) => {
      setSelected(null);
      map.current?.flyTo(cam);
      takePending();
    };
    const waiting = takePending();
    if (waiting) setTimeout(() => go(waiting), 100);
    return onFly(go);
  }, []);

  const tooWide = region ? region.lngDelta > MAX_LOOKUP_WIDTH : false;

  // The name of the area last looked up, shown under the headline so you know where the map is.
  const [place, setPlace] = useState<{ key: string; name: string } | null>(null);
  const placeKey = ev.region ? `${ev.region.lat.toFixed(2)},${ev.region.lng.toFixed(2)}` : '';
  useEffect(() => {
    if (!ev.region || !placeKey) return;
    const { lat, lng } = ev.region;
    let live = true;
    void describe(lat, lng).then((w) => {
      const city = nearestCity(lat, lng);
      const name = w?.locality || (city ? `${city.name}, ${city.region}` : '');
      if (live) setPlace({ key: placeKey, name });
    });
    return () => {
      live = false;
    };
  }, [placeKey, ev.region]);
  const placeName = place && place.key === placeKey ? place.name : '';

  // Look up an area when the map settles somewhere new, or after a source changed.
  useEffect(() => {
    if (!region || tooWide || ev.loading) return;
    if (movedFar(ev.region, region)) void events.load(region);
  }, [region, tooWide, ev.region, ev.loading]);

  const onRegion = useCallback((r: Region, cam: Camera) => {
    setRegion(r);
    store.update((d) => ({ ...d, lastCamera: cam }));
  }, []);

  const span = useMemo(() => windowFor(kind, now, kind === 'day' ? day : undefined), [kind, now, day]);
  const timed = useMemo(() => applyFilter(ev.events, { window: span, categories: [] }), [ev.events, span]);
  const visibleAll = useMemo(() => (region ? inView(timed, region) : []), [timed, region]);
  const counts = useMemo(() => countByCategory(visibleAll), [visibleAll]);
  const visible = useMemo(() => (cats.length ? visibleAll.filter((e) => cats.includes(e.category)) : visibleAll), [visibleAll, cats]);
  const spots = useMemo(() => (region ? groupPins(visible, region) : []), [visible, region]);

  const pins: MapPinSpec[] = useMemo(
    () =>
      spots.map((s) => ({
        id: s.id,
        lat: s.lat,
        lng: s.lng,
        color: s.category ? catColor(s.category, dark) : dark ? '#E9E6DE' : '#22252B',
        symbol: s.category ? CATEGORY_INFO[s.category].sf : 'circle.fill',
        count: s.events.length > 1 ? s.events.length : undefined,
        title: s.events.length > 1 ? `${s.events.length} events` : s.events[0].title,
      })),
    [spots, dark],
  );

  const spot: PinSpot | undefined = selected ? spots.find((s) => s.id === selected) : undefined;
  const single: Event | undefined = spot && spot.events.length === 1 ? spot.events[0] : undefined;

  const onPinPress = (id: string) => {
    tap();
    const s = spots.find((x) => x.id === id);
    if (!s) return;
    if (s.events.length > 1 && !oneSpot(s) && region && region.lngDelta > 0.01) {
      // A cluster of separate places: come in closer so they split apart.
      const zoomNow = zoomForLngDelta(region.lngDelta);
      map.current?.flyTo({ lat: s.lat, lng: s.lng, zoom: Math.min(17, zoomNow + 2) });
      setSelected(null);
      return;
    }
    setSelected(id);
    setListOpen(false);
  };

  const toggleCat = (cat: Category) => setCats((prev) => (prev.includes(cat) ? prev.filter((x) => x !== cat) : [...prev, cat]));

  const goToMe = async () => {
    const r = await locate();
    if (r.ok) {
      setUserShown(true);
      map.current?.flyTo({ lat: r.lat, lng: r.lng, zoom: 13.5 });
    } else {
      router.push('/find');
    }
  };

  const openEvent = (e: Event) => router.push({ pathname: '/event/[id]', params: { id: e.id } });

  const failed = ev.sources.filter((s) => s.state === 'failed');
  const nothingSetUp = !doc.settings.sample && !doc.settings.ticketmasterKey && doc.feeds.length === 0;
  const whenWords = kind === 'day' ? `on ${dayChip(day, now) === 'Today' ? 'today' : dayChip(day, now)}` : WINDOW_WORDS[kind];
  // "on tonight" reads as a listing; a picked day already carries its own "on".
  const onWords = kind === 'tonight' || kind === 'tomorrow' ? `on ${whenWords}` : whenWords;

  let headline: string;
  if (!region || (ev.loading && !ev.events.length)) headline = 'Looking around…';
  else if (tooWide) headline = 'Zoom in on a city';
  else if (visible.length === 0) headline = `Nothing found ${whenWords}`;
  else headline = `${visible.length} ${visible.length === 1 ? 'thing' : 'things'} ${onWords}`;

  const topPad = insets.top + (Platform.OS === 'web' ? 10 : 4);
  const bottomPad = Platform.OS === 'web' ? 84 : insets.bottom + 56;

  return (
    <View style={{ flex: 1, backgroundColor: c.page }}>
      <EventMap
        ref={map}
        style={StyleSheet.absoluteFill}
        pins={pins}
        initial={initial}
        selectedId={selected}
        showsUser={userShown}
        onPinPress={onPinPress}
        onMapPress={() => {
          setSelected(null);
          setListOpen(false);
        }}
        onRegion={onRegion}
      />

      {/* Filters along the top */}
      <View style={[styles.top, { paddingTop: topPad }]} pointerEvents="box-none">
        <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.chipRow} testID="time-chips">
          {TIME_CHIPS.map((t) => (
            <Chip
              key={t.kind}
              testID={`when-${t.kind}`}
              label={t.kind === 'day' && kind === 'day' ? dayChip(day, now) : t.label}
              selected={kind === t.kind}
              onPress={() => {
                setKind(t.kind);
                setSelected(null);
              }}
            />
          ))}
        </ScrollView>
        {kind === 'day' ? (
          <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.chipRow} testID="day-strip">
            {nextDays(now, 14).map((d) => (
              <Pressable
                key={d}
                testID={`day-${dayChip(d, now)}`}
                accessibilityRole="button"
                accessibilityState={{ selected: d === day }}
                onPress={() => {
                  tap();
                  setDay(d);
                }}
                style={[styles.dayCell, { backgroundColor: d === day ? c.ink : c.glass, borderColor: c.glassEdge }]}>
                <Text style={[type.stamp, { fontSize: 11, lineHeight: 12, color: d === day ? c.page : c.ink3 }]}>{dayChip(d, now) === 'Today' ? 'Today' : dayChip(d, now).split(' ')[0]}</Text>
                <Text style={[styles.dayNum, { color: d === day ? c.page : c.ink }]}>{new Date(d).getDate()}</Text>
              </Pressable>
            ))}
          </ScrollView>
        ) : null}
        <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.chipRow} testID="kind-chips">
          {CATEGORY_ORDER.filter((cat) => cats.includes(cat) || (counts[cat] ?? 0) > 0 || visibleAll.length === 0).map((cat) => (
            <Chip key={cat} testID={`kind-${cat}`} label={CATEGORY_INFO[cat].label} category={cat} count={counts[cat]} selected={cats.includes(cat)} onPress={() => toggleCat(cat)} />
          ))}
          {cats.length ? <Chip testID="kind-clear" label="Show all" selected={false} onPress={() => setCats([])} /> : null}
        </ScrollView>
      </View>

      {/* Round controls on the right */}
      {listOpen && !single ? null : (
        <View style={[styles.floats, { bottom: bottomPad + (single ? 222 : 86) }]} pointerEvents="box-none">
          <FloatButton testID="find-city" icon="search" label="Find a city" onPress={() => router.push('/find')} />
          <FloatButton testID="locate" icon="locate" label="Where I am" onPress={() => void goToMe()} />
        </View>
      )}

      {/* The bottom: a chosen event, a group at one spot, or the listing for the view */}
      <View style={[styles.bottom, { paddingBottom: bottomPad }]} pointerEvents="box-none">
        {single ? (
          <EventCard
            event={single}
            now={now}
            saved={isSaved(doc, single.id)}
            onOpen={() => openEvent(single)}
            onClose={() => setSelected(null)}
            onSave={() => {
              success();
              store.update((d) => toggleSaved(d, single));
            }}
            onNavigate={() => void navigate({ lat: single.lat, lng: single.lng, name: single.venue || single.title, address: single.address }, doc.settings.navApp)}
          />
        ) : (
          <View style={[styles.sheet, { backgroundColor: c.card, borderColor: c.glassEdge }]} testID="listing">
            <Pressable
              accessibilityRole="button"
              accessibilityLabel={spot ? `${spot.events.length} events here` : headline}
              accessibilityHint={listOpen ? 'Hides the list' : 'Shows the list'}
              testID="listing-head"
              onPress={() => {
                tap();
                if (spot) setSelected(null);
                else setListOpen((o) => !o);
              }}
              style={styles.sheetHead}>
              <View style={{ flex: 1 }}>
                <Text style={[type.displaySmall, { color: c.ink }]} numberOfLines={1}>
                  {spot ? `${spot.events.length} at ${spot.events[0].venue || 'this spot'}` : headline}
                </Text>
                <Text style={[type.footnote, { color: c.ink2, marginTop: 1 }]} numberOfLines={1}>
                  {spot
                    ? 'Tap one for details and directions'
                    : tooWide
                      ? 'Events load for the area in view'
                      : nothingSetUp
                        ? 'Add a source in Settings to fill the map'
                        : failed.length
                          ? `${failed.map((f) => f.name).join(', ')} could not load`
                          : [placeName, cats.length ? cats.map((x) => CATEGORY_INFO[x].label).join(', ') : ''].filter(Boolean).join(' · ') ||
                            (visible.length ? 'Tap a pin for directions' : 'Try another day or a wider view')}
                </Text>
              </View>
              {ev.loading ? <ActivityIndicator color={c.ink2} /> : <Icon name={spot ? 'close' : listOpen ? 'down' : 'up'} size={16} color={c.ink2} />}
            </Pressable>
            {spot || listOpen ? (
              <ScrollView style={{ maxHeight: Math.min(spot ? 260 : 340, screenH * 0.42) }} contentContainerStyle={{ paddingHorizontal: 16, paddingBottom: 6 }} testID="listing-rows">
                {(spot ? spot.events : visible).map((e, i, arr) => (
                  <EventRow key={e.id} testID={`row-${e.id}`} event={e} now={now} last={i === arr.length - 1} onPress={() => openEvent(e)} />
                ))}
                {!spot && visible.length === 0 && !tooWide ? (
                  <EmptyNote nothingSetUp={nothingSetUp} canWiden={kind !== 'week'} onSettings={() => router.push('/settings')} onWiden={() => setKind('week')} />
                ) : null}
              </ScrollView>
            ) : null}
          </View>
        )}
      </View>
    </View>
  );
}

function EmptyNote({ nothingSetUp, canWiden, onSettings, onWiden }: { nothingSetUp: boolean; canWiden: boolean; onSettings: () => void; onWiden: () => void }) {
  const { c } = useTheme();
  const action = nothingSetUp ? { label: 'Set up sources', onPress: onSettings, id: 'empty-settings' } : canWiden ? { label: 'Show this week', onPress: onWiden, id: 'empty-widen' } : null;
  return (
    <View style={{ paddingVertical: 14, gap: 6 }}>
      <Text style={[type.subhead, { color: c.ink2 }]}>
        {nothingSetUp ? 'Add a free Ticketmaster key or a calendar link to fill the map.' : 'Zoom out a little, or clear a kind.'}
      </Text>
      {action ? (
        <Pressable accessibilityRole="button" onPress={action.onPress} testID={action.id}>
          <Text style={[type.subhead, { color: c.link, fontWeight: '600' }]}>{action.label}</Text>
        </Pressable>
      ) : null}
    </View>
  );
}

function EventCard({
  event,
  now,
  saved,
  onOpen,
  onClose,
  onSave,
  onNavigate,
}: {
  event: Event;
  now: number;
  saved: boolean;
  onOpen: () => void;
  onClose: () => void;
  onSave: () => void;
  onNavigate: () => void;
}) {
  const { c } = useTheme();
  return (
    <View style={[styles.card, { backgroundColor: c.card, borderColor: c.glassEdge }]} testID="event-card">
      <Pressable accessibilityRole="button" accessibilityLabel={`${event.title}. Details`} onPress={onOpen} testID="event-card-open">
        <View style={styles.cardTop}>
          <KindTag category={event.category} />
          <Pressable accessibilityRole="button" accessibilityLabel="Close" hitSlop={12} onPress={onClose} testID="event-card-close">
            <Icon name="close" size={15} color={c.ink3} />
          </Pressable>
        </View>
        <Text style={[type.displaySmall, { color: c.ink, marginTop: 6 }]} numberOfLines={2}>
          {event.title}
        </Text>
        <Text style={[type.subhead, { color: c.ink, marginTop: 4, fontWeight: '600' }]} numberOfLines={1}>
          {when(event, now)}
        </Text>
        <Text style={[type.footnote, { color: c.ink2, marginTop: 2 }]} numberOfLines={2}>
          {[event.venue || event.address, event.price].filter(Boolean).join(' · ')}
        </Text>
      </Pressable>
      <View style={styles.cardActions}>
        <Pressable accessibilityRole="button" testID="event-card-navigate" onPress={onNavigate} style={({ pressed }) => [styles.navButton, { backgroundColor: c.button, opacity: pressed ? 0.8 : 1 }]}>
          <Icon name="navigate" size={18} color={c.onButton} />
          <Text style={[type.title, { color: c.onButton }]}>Navigate</Text>
        </Pressable>
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={saved ? 'Saved. Tap to remove' : 'Save'}
          testID="event-card-save"
          onPress={onSave}
          style={({ pressed }) => [styles.squareButton, { backgroundColor: c.sunk, opacity: pressed ? 0.7 : 1 }]}>
          <Icon name={saved ? 'bookmarkFill' : 'bookmark'} size={19} color={c.ink} />
        </Pressable>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  top: { position: 'absolute', left: 0, right: 0, top: 0, gap: 7 },
  chipRow: { paddingHorizontal: 12, gap: 7 },
  dayCell: { width: 46, height: 48, borderRadius: 10, alignItems: 'center', justifyContent: 'center', borderWidth: HAIRLINE },
  dayNum: { fontFamily: 'BigShouldersDisplay_800ExtraBold', fontSize: 20, lineHeight: 22 },
  floats: { position: 'absolute', right: 12, gap: 10 },
  bottom: { position: 'absolute', left: 0, right: 0, bottom: 0, paddingHorizontal: 10 },
  sheet: { borderRadius: 16, borderWidth: HAIRLINE, overflow: 'hidden', shadowColor: '#000', shadowOpacity: 0.12, shadowRadius: 12, shadowOffset: { width: 0, height: 3 } },
  sheetHead: { flexDirection: 'row', alignItems: 'center', gap: 10, paddingHorizontal: 16, paddingVertical: 12 },
  card: { borderRadius: 16, borderWidth: HAIRLINE, padding: 16, shadowColor: '#000', shadowOpacity: 0.16, shadowRadius: 14, shadowOffset: { width: 0, height: 4 } },
  cardTop: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  cardActions: { flexDirection: 'row', gap: 8, marginTop: 14 },
  navButton: { flex: 1, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 8, height: 48, borderRadius: 12 },
  squareButton: { width: 48, height: 48, borderRadius: 12, alignItems: 'center', justifyContent: 'center' },
});

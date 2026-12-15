import { useLocalSearchParams, useRouter } from 'expo-router';
import { useEffect, useState } from 'react';
import { Linking, Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { CONNECTED, fetchSummary, type Summary } from '@/community';
import { destination, PERIODS, periodsFor, source } from '@/domain/dataset';
import { intentKey, removeIntent, setLevel, setPin, toggleSaved } from '@/domain/doc';
import { encode } from '@/domain/geohash';
import { heatCells } from '@/domain/heat';
import { rankRange } from '@/domain/rank';
import type { IntentLevel } from '@/domain/types';
import { addDays, defaultWeek, rangeLabel, weekStartOf } from '@/domain/weeks';
import { success, tap } from '@/platform/haptics';
import { selection } from '@/state/selection';
import { store, useDoc } from '@/state/store';
import { LEVEL_LABEL } from '@/ui/DestinationCard';
import { Icon } from '@/ui/Icon';
import { CertaintyTag, Chip, Note, PAD, SectionTitle, TierTag } from '@/ui/kit';
import { StayMap } from '@/ui/StayMap';
import { HAIRLINE, type, useTheme } from '@/ui/theme';

// One destination for one week: why it's busy, your intent, and where people
// are staying.

const LEVELS: IntentLevel[] = ['interested', 'planning', 'going'];
const HERO = 340;

function RoundButton({ icon, label, onPress, testID }: { icon: 'back' | 'bookmark' | 'bookmarkFill'; label: string; onPress: () => void; testID: string }) {
  const { c } = useTheme();
  return (
    <Pressable testID={testID} accessibilityRole="button" accessibilityLabel={label} hitSlop={6} onPress={onPress} style={[styles.round, { backgroundColor: c.card }]}>
      <Icon name={icon} size={20} color={c.ink} />
    </Pressable>
  );
}

export default function Place() {
  const { c } = useTheme();
  const insets = useSafeAreaInsets();
  const router = useRouter();
  const params = useLocalSearchParams<{ id: string; start?: string; end?: string }>();
  const dest = destination(params.id);
  const iso = /^\d{4}-\d{2}-\d{2}$/;
  const start = params.start && iso.test(params.start) ? params.start : defaultWeek(new Date().toISOString().slice(0, 10));
  const end = params.end && iso.test(params.end) && params.end >= start ? params.end : addDays(start, 6);
  // Answers and pins are kept per week: the week your trip starts in.
  const week = weekStartOf(start);
  const doc = useDoc();
  const key = dest ? intentKey(dest.id, week) : '';
  const mine = doc.intents[key];
  const saved = dest ? doc.saved.includes(dest.id) : false;
  const [picking, setPicking] = useState(false);
  const [summary, setSummary] = useState<Summary | null>(null);

  useEffect(() => {
    if (!dest) return;
    let live = true;
    void fetchSummary(dest.id, week).then((s) => live && setSummary(s));
    return () => {
      live = false;
    };
  }, [dest, week]);

  const ranked = dest ? rankRange([dest], PERIODS, start, end)[0] : undefined;
  const cells = heatCells(summary?.cells ?? {}, mine?.cell);
  const later = dest ? periodsFor(dest.id).filter((p) => p.end >= start && !ranked?.reasons.some((r) => r.period.id === p.id)) : [];

  if (!dest) {
    return (
      <View style={{ flex: 1, padding: PAD, backgroundColor: c.page }}>
        <Text style={[type.title, { color: c.ink }]}>We don’t have that place.</Text>
      </View>
    );
  }

  return (
    <ScrollView style={{ flex: 1, backgroundColor: c.page }} contentContainerStyle={{ paddingBottom: insets.bottom + 40 }} testID="place">
      <View style={{ height: HERO + insets.top }}>
        <StayMap
          center={dest.areas[0] ? { lat: dest.areas[0].lat, lng: dest.areas[0].lng, zoom: 13 } : { lat: dest.lat, lng: dest.lng, zoom: dest.zoom }}
          areas={dest.areas}
          cells={cells}
          picking={picking}
          onPick={(lat, lng) => {
            store.update((d, now) => setPin(d, key, encode(lat, lng), now));
            setPicking(false);
            success();
          }}
          style={{ flex: 1 }}
        />
        <View style={[styles.topBar, { top: insets.top + 8 }]} pointerEvents="box-none">
          <RoundButton testID="back" label="Back" icon="back" onPress={() => (router.canGoBack() ? router.back() : router.replace('/'))} />
          <RoundButton
            testID="save"
            label={saved ? 'Remove from saved' : 'Save'}
            icon={saved ? 'bookmarkFill' : 'bookmark'}
            onPress={() => {
              tap();
              store.update((d) => toggleSaved(d, dest.id));
            }}
          />
        </View>
        {picking ? (
          <View style={[styles.banner, { backgroundColor: c.ink, top: insets.top + 64 }]} pointerEvents="none">
            <Text style={[type.footnote, { color: c.page, fontWeight: '600' }]}>Tap the map roughly where you’d stay</Text>
          </View>
        ) : null}
        <View style={styles.pinWrap} pointerEvents="box-none">
          <Chip
            testID="pin"
            floating
            selected={picking}
            label={picking ? 'Cancel' : mine?.cell ? 'Move my pin' : 'Drop my pin'}
            onPress={() => setPicking((p) => !p)}
          />
        </View>
      </View>
      <View style={[styles.sheet, { backgroundColor: c.page }]}>
        <Text style={[type.display, { color: c.ink }]}>{dest.name}</Text>
        <Text style={[type.subhead, { color: c.ink2, marginTop: 4 }]}>{`${dest.state}  ·  ${rangeLabel(start, end)}`}</Text>
        {ranked ? (
          <View style={{ marginTop: 12 }}>
            <TierTag tier={ranked.tier} />
          </View>
        ) : null}
      </View>

      <SectionTitle>{ranked ? 'Why it’s busy' : 'This week'}</SectionTitle>
      {ranked ? (
        ranked.reasons.map(({ period }) => {
          const links = period.sourceIds.map((s) => source(s)).filter((s) => s && s.url);
          return (
            <View key={period.id} style={[styles.reason, { borderBottomColor: c.rule }]} testID={`reason-${period.id}`}>
              <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 8 }}>
                <Text style={[type.title, { color: c.ink, flex: 1 }]}>{period.name}</Text>
                <CertaintyTag certainty={period.certainty} />
              </View>
              <Text style={[type.footnote, { color: c.ink2, marginTop: 2 }]}>{rangeLabel(period.start, period.end)}</Text>
              <Text style={[type.subhead, { color: c.ink, marginTop: 6 }]}>{period.why}</Text>
              {links.map((s) => (
                <Pressable key={s!.id} accessibilityRole="link" onPress={() => void Linking.openURL(s!.url)} style={{ flexDirection: 'row', alignItems: 'center', gap: 4, marginTop: 6 }}>
                  <Text style={[type.footnote, { color: c.link }]}>{`Source: ${s!.publisher}`}</Text>
                  <Icon name="link" size={11} color={c.link} />
                </Pressable>
              ))}
            </View>
          );
        })
      ) : (
        <Note style={{ paddingHorizontal: PAD }}>Nothing big we know of this week. It may still be a good trip; it just won’t be packed.</Note>
      )}

      <SectionTitle>Are you thinking of going?</SectionTitle>
      <View style={[styles.levels, { paddingHorizontal: PAD }]}>
        {LEVELS.map((level) => {
          const on = mine?.level === level;
          return (
            <Pressable
              key={level}
              testID={`level-${level}`}
              accessibilityRole="button"
              accessibilityState={{ selected: on }}
              onPress={() => {
                tap();
                store.update((d, now) => setLevel(d, key, level, now));
                if (!on) success();
              }}
              style={[styles.level, on ? { backgroundColor: c.packed, borderColor: c.packed } : { borderColor: c.rule, backgroundColor: c.card }]}>
              <Text style={[type.title, { color: on ? c.onHeat : c.ink }]}>{LEVEL_LABEL[level]}</Text>
            </Pressable>
          );
        })}
      </View>
      <Note style={{ paddingHorizontal: PAD, marginTop: 8 }}>
        {mine ? 'Tap your choice again to take it back. Going just means you plan to; nobody checks bookings.' : 'Anonymous, and you can change it any time.'}
      </Note>
      <View style={[styles.community, { backgroundColor: c.sunk, marginHorizontal: PAD }]} testID="community">
        <Icon name="people" size={18} color={c.ink2} />
        <Text style={[type.footnote, { color: c.ink2, flex: 1 }]}>
          {CONNECTED && summary
            ? `${summary.counts.interested} interested, ${summary.counts.planning} planning, ${summary.counts.going} going (self-reported)`
            : 'Counts from other people show here once enough of them have picked this week.'}
        </Text>
      </View>

      <SectionTitle>Where would you stay?</SectionTitle>
      <View style={{ paddingHorizontal: PAD, gap: 10 }}>
        <Note>
          {mine?.cell
            ? 'Your pin is on the map above. Move it any time.'
            : 'Use Drop my pin on the map above, roughly where you’d stay. People’s pins build the heat map for this week.'}
        </Note>
        {dest.areas.length > 0 ? <Note>{`Amber circles are the usual busy areas (${dest.areas.map((a) => a.name).join('; ')}). Coral squares are where people drop pins.`}</Note> : null}
        {mine?.cell ? (
          <Pressable testID="pin-remove" accessibilityRole="button" onPress={() => store.update((d, now) => setPin(d, key, undefined, now))}>
            <Text style={[type.subhead, { color: c.link }]}>Remove my pin</Text>
          </Pressable>
        ) : null}
        <Note>Your pin is saved as an area of a few blocks, never the exact spot, and others only see areas where at least three people dropped pins.</Note>
      </View>

      {later.length > 0 ? (
        <>
          <SectionTitle>Later this season here</SectionTitle>
          {later.map((p) => (
            <Pressable
              key={p.id}
              accessibilityRole="button"
              onPress={() => {
                const s0 = p.start < start ? start : p.start;
                const e0 = addDays(s0, 6);
                selection.set({ start: s0, end: e0 });
                router.setParams({ start: s0, end: e0 });
              }}
              style={[styles.reason, { borderBottomColor: c.rule }]}>
              <Text style={[type.title, { color: c.ink }]}>{p.name}</Text>
              <Text style={[type.footnote, { color: c.ink2 }]}>{rangeLabel(p.start, p.end)}</Text>
            </Pressable>
          ))}
        </>
      ) : null}
      {mine ? (
        <Pressable testID="forget" onPress={() => store.update((d) => removeIntent(d, key))} style={{ marginTop: 28 }}>
          <Text style={[type.subhead, { color: c.red, textAlign: 'center' }]}>Take back my answer and pin</Text>
        </Pressable>
      ) : null}
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  topBar: { position: 'absolute', left: PAD, right: PAD, flexDirection: 'row', justifyContent: 'space-between' },
  round: { width: 40, height: 40, borderRadius: 20, alignItems: 'center', justifyContent: 'center', shadowColor: '#000', shadowOpacity: 0.18, shadowRadius: 8, shadowOffset: { width: 0, height: 2 }, elevation: 3 },
  pinWrap: { position: 'absolute', right: PAD, bottom: 34 },
  sheet: { marginTop: -22, borderTopLeftRadius: 22, borderTopRightRadius: 22, paddingHorizontal: PAD, paddingTop: 20 },
  reason: { paddingHorizontal: PAD, paddingVertical: 14, borderBottomWidth: HAIRLINE },
  levels: { flexDirection: 'row', gap: 8 },
  level: { flex: 1, alignItems: 'center', paddingVertical: 12, borderRadius: 12, borderWidth: 1 },
  community: { flexDirection: 'row', alignItems: 'center', gap: 10, padding: 12, borderRadius: 12, marginTop: 14 },
  banner: { position: 'absolute', alignSelf: 'center', paddingHorizontal: 12, paddingVertical: 6, borderRadius: 14 },
});

import { useLocalSearchParams, useRouter } from 'expo-router';
import { useEffect, useRef, useState } from 'react';
import { Linking, Pressable, ScrollView, type ScrollViewInstance, Share, StyleSheet, Text, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { CONNECTED, fetchSummary, type Summary } from '@/community';
import { destination, PERIODS, periodsFor, source } from '@/domain/dataset';
import { intentKey, removeIntent, setLevel, setPin, toggleSaved } from '@/domain/doc';
import { center, encode } from '@/domain/geohash';
import { heatCells } from '@/domain/heat';
import { rankRange, TIER_LABEL } from '@/domain/rank';
import { AREA_RADIUS, type IntentLevel } from '@/domain/types';
import { planReminders } from '@/domain/reminders';
import { shareText } from '@/domain/share';
import { crowdDetail, sampleSummary, SHOW_FROM, total } from '@/domain/social';
import { isCollegeSpringBreak, schoolsOff } from '@/domain/schools';
import { addDays, defaultWeek, nights, rangeLabel, shortDate, weekStartOf } from '@/domain/weeks';
import { success, tap } from '@/platform/haptics';
import { askPermission } from '@/platform/notify';
import { selection } from '@/state/selection';
import { store, useDoc } from '@/state/store';
import { PlaceImage } from '@/ui/PlaceImage';
import { usePhoto } from '@/state/photos';
import { LEVEL_LABEL } from '@/ui/DestinationCard';
import { Icon } from '@/ui/Icon';
import { CertaintyTag, Note, PAD, SectionTitle, TierTag } from '@/ui/kit';
import { StayMap } from '@/ui/StayMap';
import { HAIRLINE, type, useTheme } from '@/ui/theme';

// One destination for one week, laid out like a listing: its cover, why it's
// busy, your answer, and where people are staying, with your dates and the
// main action kept in a bar along the bottom.

const LEVELS: IntentLevel[] = ['interested', 'planning', 'going'];
const HERO = 300;
const SCHOOLS_SHOWN = 5;

function RoundButton({ icon, label, onPress, testID, tint }: { icon: 'back' | 'heart' | 'heartFill' | 'share'; label: string; onPress: () => void; testID: string; tint?: string }) {
  const { c } = useTheme();
  return (
    <Pressable testID={testID} accessibilityRole="button" accessibilityLabel={label} hitSlop={6} onPress={onPress} style={[styles.round, { backgroundColor: c.card }]}>
      <Icon name={icon} size={20} color={tint ?? c.ink} />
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
  const [allSchools, setAllSchools] = useState(false);
  const [summary, setSummary] = useState<Summary | null>(null);
  const scroller = useRef<ScrollViewInstance>(null);
  const photo = usePhoto(params.id);
  const [levelsY, setLevelsY] = useState(0);

  useEffect(() => {
    if (!dest) return;
    let live = true;
    void fetchSummary(dest.id, week).then((s) => live && setSummary(s));
    return () => {
      live = false;
    };
  }, [dest, week]);

  const reminder = dest && mine ? planReminders(doc, new Date(), destination).find((p) => p.key === key) : undefined;
  const off = schoolsOff(start, end);
  const ranked = dest ? rankRange([dest], PERIODS, start, end)[0] : undefined;
  const crowd = dest && doc.sample ? sampleSummary(dest, week, ranked?.score ?? 0) : CONNECTED ? summary : null;
  const cells = heatCells(crowd?.cells ?? {}, undefined);
  const myArea = mine?.cell ? { ...center(mine.cell), radius: AREA_RADIUS } : null;
  const later = dest ? periodsFor(dest.id).filter((p) => p.end >= start && !ranked?.reasons.some((r) => r.period.id === p.id)) : [];

  if (!dest) {
    return (
      <View style={{ flex: 1, padding: PAD, backgroundColor: c.page }}>
        <Text style={[type.title, { color: c.ink }]}>We don’t have that place.</Text>
      </View>
    );
  }

  const nightsCount = nights(start, end);

  return (
    <View style={{ flex: 1, backgroundColor: c.page }}>
      <ScrollView ref={scroller} style={{ flex: 1 }} contentContainerStyle={{ paddingBottom: insets.bottom + 110 }} testID="place">
        <View style={{ height: HERO + insets.top, backgroundColor: c.sunk }}>
          <PlaceImage destination={dest} style={StyleSheet.absoluteFill} />
          {photo ? (
            <Pressable
              testID="photo-credit"
              accessibilityRole="link"
              accessibilityLabel={`Photo by ${photo.author} on ${photo.source}`}
              onPress={() => void Linking.openURL(photo.page)}
              style={styles.credit}>
              <Text style={[type.caption, { color: '#FFFFFF' }]} numberOfLines={1}>{`Photo: ${photo.author} / ${photo.source}`}</Text>
            </Pressable>
          ) : null}
          <View style={[styles.topBar, { top: insets.top + 8 }]} pointerEvents="box-none">
            <RoundButton testID="back" label="Back" icon="back" onPress={() => (router.canGoBack() ? router.back() : router.replace('/'))} />
            <View style={{ flexDirection: 'row', gap: 10 }}>
              <RoundButton
                testID="share"
                label="Share"
                icon="share"
                onPress={() => {
                  tap();
                  void Share.share({ message: shareText(dest.name, start, end, ranked?.reasons[0]?.period.name, off.length) }).catch(() => {});
                }}
              />
              <RoundButton
                testID="save"
                label={saved ? 'Remove from saved' : 'Save'}
                icon={saved ? 'heartFill' : 'heart'}
                tint={saved ? c.packed : undefined}
                onPress={() => {
                  tap();
                  store.update((d) => toggleSaved(d, dest.id));
                }}
              />
            </View>
          </View>
        </View>
        <View style={[styles.sheet, { backgroundColor: c.page }]}>
          <Text style={[type.display, { color: c.ink }]}>{dest.name}</Text>
          <Text style={[type.subhead, { color: c.ink2, marginTop: 4 }]}>{`${dest.state}  ·  ${rangeLabel(start, end)}`}</Text>
          {ranked ? (
            <View style={styles.facts}>
              <TierTag tier={ranked.tier} />
              {off.length > 0 && ranked.reasons.some((r) => isCollegeSpringBreak(r.period.id)) ? (
                <View style={styles.fact}>
                  <Icon name="school" size={15} color={c.ink2} />
                  <Text style={[type.footnote, { color: c.ink2 }]}>{`${off.length} ${off.length === 1 ? 'school' : 'schools'} on break`}</Text>
                </View>
              ) : null}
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
                {isCollegeSpringBreak(period.id) && off.length > 0 ? (
                  <Pressable
                    testID="schools-off"
                    accessibilityRole="button"
                    disabled={off.length <= SCHOOLS_SHOWN}
                    onPress={() => setAllSchools((v) => !v)}
                    style={{ marginTop: 8 }}>
                    <Text style={[type.footnote, { color: c.ink2 }]}>
                      <Text style={{ color: c.ink, fontWeight: '600' }}>{`${off.length} ${off.length === 1 ? 'school' : 'schools'} off: `}</Text>
                      {allSchools || off.length <= SCHOOLS_SHOWN
                        ? off.map((x) => x.name).join(', ')
                        : `${off
                            .slice(0, SCHOOLS_SHOWN)
                            .map((x) => x.name)
                            .join(', ')}, `}
                      {!allSchools && off.length > SCHOOLS_SHOWN ? <Text style={{ color: c.link }}>{`+${off.length - SCHOOLS_SHOWN} more`}</Text> : null}
                    </Text>
                  </Pressable>
                ) : null}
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
          <Note style={{ paddingHorizontal: PAD }}>Nothing big on these dates.</Note>
        )}

        <View onLayout={(e) => setLevelsY(e.nativeEvent.layout.y)}>
          <SectionTitle>Thinking of going?</SectionTitle>
        </View>
        <View style={[styles.levels, { marginHorizontal: PAD, backgroundColor: c.sunk }]} accessibilityRole="radiogroup">
          {LEVELS.map((level) => {
            const on = mine?.level === level;
            return (
              <Pressable
                key={level}
                testID={`level-${level}`}
                accessibilityRole="radio"
                accessibilityState={{ selected: on, checked: on }}
                onPress={() => {
                  tap();
                  store.update((d, now) => setLevel(d, key, level, now));
                  if (!on) {
                    success();
                    if (!doc.remindersOff) void askPermission();
                  }
                }}
                style={[styles.level, on && { backgroundColor: c.packed, shadowColor: c.shadow }]}>
                <Text style={[type.subhead, { color: on ? c.onHeat : c.ink, fontWeight: on ? '700' : '500' }]}>{LEVEL_LABEL[level]}</Text>
              </Pressable>
            );
          })}
        </View>
        <Note style={{ paddingHorizontal: PAD, marginTop: 8 }}>
          {mine ? `Tap again to undo.${reminder ? ` Reminder on ${shortDate(reminder.day)}.` : ''}` : 'Anonymous. Change it any time.'}
        </Note>
        <View style={[styles.community, { backgroundColor: c.sunk, marginHorizontal: PAD }]} testID="community">
          <Icon name="people" size={18} color={c.ink2} />
          <Text style={[type.footnote, { color: c.ink2, flex: 1 }]}>
            {crowdDetail(crowd)}
            {crowd?.medianNights && total(crowd) >= SHOW_FROM ? `. Most stay ${crowd.medianNights} nights.` : ''}
          </Text>
        </View>

        <SectionTitle>Where would you stay?</SectionTitle>
        <View style={[styles.mapCard, { marginHorizontal: PAD, backgroundColor: c.sunk }]}>
          <StayMap
            center={dest.areas[0] ? { lat: dest.areas[0].lat, lng: dest.areas[0].lng, zoom: 12.5 } : { lat: dest.lat, lng: dest.lng, zoom: dest.zoom }}
            areas={dest.areas}
            cells={cells}
            mine={myArea}
            picking
            onPick={(lat, lng) => {
              store.update((d, now) => setPin(d, key, encode(lat, lng, 7), now));
              success();
            }}
            style={{ flex: 1 }}
          />
          {!mine?.cell ? (
            <View testID="pin-hint" style={[styles.banner, { backgroundColor: c.ink }]} pointerEvents="none">
              <Text style={[type.footnote, { color: c.page, fontWeight: '600' }]}>Tap where you’d stay</Text>
            </View>
          ) : null}
        </View>
        <View style={{ paddingHorizontal: PAD, gap: 10, marginTop: 10 }}>
          {mine?.cell ? (
            <Pressable testID="pin-remove" accessibilityRole="button" onPress={() => store.update((d, now) => setPin(d, key, undefined, now))}>
              <Text style={[type.subhead, { color: c.link }]}>Remove my spot</Text>
            </Pressable>
          ) : null}
          <Note>{`${dest.areas.length > 0 ? 'Amber: popular spots. Coral: where people plan to stay. ' : ''}Tap again to move yours.`}</Note>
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
            <Text style={[type.subhead, { color: c.red, textAlign: 'center' }]}>Clear my answer and spot</Text>
          </Pressable>
        ) : null}
      </ScrollView>

      <View testID="bottom-bar" style={[styles.bar, { paddingBottom: insets.bottom + 12, backgroundColor: c.page, borderTopColor: c.rule }]}>
        <View style={{ flex: 1, minWidth: 0 }}>
          <Text style={[type.title, { color: c.ink }]} numberOfLines={1}>
            {rangeLabel(start, end)}
          </Text>
          <Text style={[type.footnote, { color: c.ink2 }]} numberOfLines={1}>
            {`${nightsCount > 0 ? `${nightsCount} ${nightsCount === 1 ? 'night' : 'nights'}` : 'One day'}${ranked ? `  ·  ${TIER_LABEL[ranked.tier]}` : ''}`}
          </Text>
        </View>
        <Pressable
          testID="bar-cta"
          accessibilityRole="button"
          onPress={() => {
            tap();
            scroller.current?.scrollTo({ y: levelsY - 8, animated: true });
          }}
          style={({ pressed }) => [styles.cta, { backgroundColor: mine ? c.sunk : c.packed, opacity: pressed ? 0.85 : 1 }]}>
          {mine ? <Icon name="check" size={16} color={c.ink} /> : null}
          <Text style={[type.title, { color: mine ? c.ink : '#FFFFFF' }]}>{mine ? LEVEL_LABEL[mine.level] : 'Are you going?'}</Text>
        </Pressable>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  credit: { position: 'absolute', right: 12, bottom: 34, maxWidth: '70%', paddingHorizontal: 8, paddingVertical: 3, borderRadius: 999, backgroundColor: 'rgba(0,0,0,0.45)' },
  facts: { flexDirection: 'row', alignItems: 'center', gap: 12, marginTop: 12 },
  fact: { flexDirection: 'row', alignItems: 'center', gap: 5 },
  mapCard: { height: 260, borderRadius: 16, overflow: 'hidden', marginTop: 6 },
  bar: { position: 'absolute', left: 0, right: 0, bottom: 0, flexDirection: 'row', alignItems: 'center', gap: 14, paddingHorizontal: PAD, paddingTop: 12, borderTopWidth: HAIRLINE },
  cta: { flexDirection: 'row', alignItems: 'center', gap: 6, paddingHorizontal: 20, paddingVertical: 13, borderRadius: 12 },
  topBar: { position: 'absolute', left: PAD, right: PAD, flexDirection: 'row', justifyContent: 'space-between' },
  round: { width: 40, height: 40, borderRadius: 20, alignItems: 'center', justifyContent: 'center', shadowColor: '#000', shadowOpacity: 0.18, shadowRadius: 8, shadowOffset: { width: 0, height: 2 }, elevation: 3 },
  sheet: { marginTop: -22, borderTopLeftRadius: 22, borderTopRightRadius: 22, paddingHorizontal: PAD, paddingTop: 20 },
  reason: { paddingHorizontal: PAD, paddingVertical: 14, borderBottomWidth: HAIRLINE },
  levels: { flexDirection: 'row', padding: 3, borderRadius: 12 },
  level: { flex: 1, alignItems: 'center', paddingVertical: 10, borderRadius: 9, shadowOpacity: 0.12, shadowRadius: 3, shadowOffset: { width: 0, height: 1 } },
  community: { flexDirection: 'row', alignItems: 'center', gap: 10, padding: 12, borderRadius: 12, marginTop: 14 },
  banner: { position: 'absolute', top: 12, alignSelf: 'center', paddingHorizontal: 12, paddingVertical: 6, borderRadius: 14 },
});

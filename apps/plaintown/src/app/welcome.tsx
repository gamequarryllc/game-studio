import { useRouter } from 'expo-router';
import { useState } from 'react';
import { ScrollView, StyleSheet, Text, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { CATEGORY_INFO } from '@/domain/categories';
import { setSettings } from '@/domain/doc';
import { SAMPLE_CENTRE } from '@/domain/sample';
import type { Category } from '@/domain/types';
import { CAN_LOCATE, locate } from '@/platform/geo';
import { events } from '@/state/events';
import { store } from '@/state/store';
import { CategoryIcon } from '@/ui/Icon';
import { Button, PAD } from '@/ui/kit';
import { catColor, HAIRLINE, type, useTheme } from '@/ui/theme';

// First run: what the app does, shown as a listings column rather than told,
// then where to start.

const COLUMN: [string, Category, string, string][] = [
  ['6 PM', 'volunteer', 'Evening shift at the food pantry', 'North of the river'],
  ['7:30 PM', 'dance', 'Swing social, beginner lesson first', 'A ballroom on Seventh Avenue'],
  ['8 PM', 'nightlife', 'Bar crawl, five stops', 'Starts at the old clock'],
  ['9 PM', 'music', 'Jazz trio on the riverwalk', 'Free, bring a chair'],
];

export default function Welcome() {
  const { c, dark } = useTheme();
  const insets = useSafeAreaInsets();
  const router = useRouter();
  const [busy, setBusy] = useState(false);

  const begin = async (sample: boolean) => {
    setBusy(!sample);
    let camera = sample ? SAMPLE_CENTRE : undefined;
    if (!sample) {
      const r = await locate();
      if (r.ok) camera = { lat: r.lat, lng: r.lng, zoom: 13 };
    }
    store.update((d) => ({ ...setSettings(d, { onboarded: true, sample: sample || d.settings.sample }), lastCamera: camera ?? d.lastCamera }));
    events.invalidate();
    setBusy(false);
    router.replace(camera || sample ? '/' : '/find');
  };

  return (
    <ScrollView style={{ flex: 1, backgroundColor: c.page }} contentContainerStyle={{ paddingTop: insets.top + 28, paddingBottom: insets.bottom + 28, paddingHorizontal: PAD }} testID="welcome">
      <Text style={[type.stamp, { color: c.ink2 }]}>What&apos;s on, wherever you are</Text>
      <Text accessibilityRole="header" style={[styles.big, { color: c.ink }]}>
        Land anywhere.{'\n'}Know what&apos;s on tonight.
      </Text>

      <View style={[styles.column, { borderTopColor: c.ink, borderBottomColor: c.ink }]}>
        <View style={styles.columnHead}>
          <Text style={[type.stamp, { color: c.ink }]}>Tonight</Text>
          <View style={[styles.marquee, { backgroundColor: c.marquee }]}>
            <Text style={[type.stamp, { color: c.onMarquee, fontSize: 12 }]}>4 near you</Text>
          </View>
        </View>
        {COLUMN.map(([time, cat, title, where], i) => (
          <View key={title} style={[styles.line, i > 0 && { borderTopWidth: HAIRLINE, borderTopColor: c.rule }]}>
            <Text style={[styles.time, { color: c.ink }]}>{time}</Text>
            <View style={{ flex: 1 }}>
              <Text style={[type.title, { color: c.ink }]}>{title}</Text>
              <View style={{ flexDirection: 'row', alignItems: 'center', gap: 5, marginTop: 1 }}>
                <CategoryIcon category={cat} size={12} color={catColor(cat, dark)} />
                <Text style={[type.footnote, { color: c.ink2 }]}>
                  {CATEGORY_INFO[cat].label} {'·'} {where}
                </Text>
              </View>
            </View>
          </View>
        ))}
      </View>

      <Text style={[type.body, { color: c.ink2, marginTop: 18 }]}>
        Pan the map over any town to see dance nights, bar crawls, volunteering, shows and meetups as pins. Pick tonight, the weekend or any day, tap a pin, and Navigate hands it to your map app.
      </Text>

      <View style={{ gap: 10, marginTop: 26 }}>
        <Button label={CAN_LOCATE ? 'Start where I am' : 'Pick a city'} icon={CAN_LOCATE ? 'locate' : 'search'} busy={busy} testID="welcome-start" onPress={() => void begin(false)} />
        <Button label="Look around the sample town" kind="secondary" testID="welcome-sample" onPress={() => void begin(true)} />
      </View>
      {CAN_LOCATE ? (
        <Text style={[type.footnote, { color: c.ink3, marginTop: 12 }]}>Your location is used to centre the map. It is not stored or sent anywhere except as the middle of the area being looked up.</Text>
      ) : null}
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  big: { fontFamily: 'BigShouldersDisplay_800ExtraBold', fontSize: 46, lineHeight: 46, marginTop: 8, letterSpacing: 0.2 },
  column: { marginTop: 26, borderTopWidth: 3, borderBottomWidth: 1 },
  columnHead: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', paddingVertical: 8 },
  marquee: { paddingHorizontal: 7, paddingVertical: 2, borderRadius: 4 },
  line: { flexDirection: 'row', gap: 12, paddingVertical: 10 },
  time: { width: 64, fontFamily: 'BigShouldersDisplay_800ExtraBold', fontSize: 19, lineHeight: 22 },
});

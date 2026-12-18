import { useRouter } from 'expo-router';
import { useMemo } from 'react';
import { Image, ScrollView, StyleSheet, Text, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { destination, DESTINATIONS, PERIODS } from '@/domain/dataset';
import { rankRange } from '@/domain/rank';
import { addDays, rangeLabel } from '@/domain/weeks';
import { SPRING_BREAK_PEAK } from '@/state/selection';
import { store } from '@/state/store';
import { PlaceImage } from '@/ui/PlaceImage';
import { Button, PAD, TierTag } from '@/ui/kit';
import { type, useTheme } from '@/ui/theme';

// First run: the app's name, what it does, a real example of what you get,
// and the 18+ confirmation folded into the start button.

const PEAK_END = addDays(SPRING_BREAK_PEAK, 6);
// A city night, a beach and a lake, fanned out like postcards.
const FAN = ['las-vegas', 'miami', 'lake-havasu'].map((id) => destination(id)!);
const TILT = ['-9deg', '0deg', '9deg'];

export default function Welcome() {
  const { c } = useTheme();
  const insets = useSafeAreaInsets();
  const router = useRouter();
  const top = useMemo(() => rankRange(DESTINATIONS, PERIODS, SPRING_BREAK_PEAK, PEAK_END, 'college').slice(0, 3), []);
  return (
    <ScrollView style={{ flex: 1, backgroundColor: c.page }} contentContainerStyle={{ flexGrow: 1, padding: PAD, paddingTop: insets.top + 24, paddingBottom: insets.bottom + 20 }}>
      <View style={{ flex: 1 }}>
        <View style={styles.brand}>
          <Image source={require('../../assets/images/icon.png')} style={styles.icon} accessibilityIgnoresInvertColors />
          <Text style={[type.heading, { color: c.ink }]}>Where’s the Party</Text>
        </View>
        <View style={styles.fan} accessible={false}>
          {FAN.map((d, i) => (
            <View
              key={d.id}
              style={[
                styles.postcard,
                { backgroundColor: c.card, shadowColor: c.shadow, zIndex: i === 1 ? 2 : 1, transform: [{ translateX: (i - 1) * 92 }, { translateY: i === 1 ? -6 : 8 }, { rotate: TILT[i] }] },
              ]}>
              <View style={styles.postcardImage}>
                <PlaceImage destination={d} style={StyleSheet.absoluteFill} />
              </View>
            </View>
          ))}
        </View>
        <Text style={[type.display, { color: c.ink, marginTop: 24 }]}>Pick your dates.{'\n'}See where everyone’s going.</Text>
        <Text style={[type.body, { color: c.ink2, marginTop: 14 }]}>Beaches, cities and lakes across the U.S., ranked by how busy they are on your dates.</Text>

        <View style={[styles.sample, { backgroundColor: c.card, shadowColor: c.shadow }]} accessible accessibilityLabel={`Example: the top spring break spots for ${rangeLabel(SPRING_BREAK_PEAK, PEAK_END)}`}>
          <Text style={[type.caption, { color: c.ink2, fontWeight: '600' }]}>{`Spring break, ${rangeLabel(SPRING_BREAK_PEAK, PEAK_END)}`}</Text>
          {top.map((r, i) => (
            <View key={r.destination.id} style={[styles.row, i > 0 && { borderTopColor: c.rule, borderTopWidth: StyleSheet.hairlineWidth }]}>
              <View style={[styles.thumb, { backgroundColor: c.sunk }]}>
                <PlaceImage destination={r.destination} style={StyleSheet.absoluteFill} />
              </View>
              <Text style={[type.title, { color: c.ink, flex: 1 }]} numberOfLines={1}>
                {`${i + 1}. ${r.destination.name}`}
              </Text>
              <TierTag tier={r.tier} />
            </View>
          ))}
        </View>
      </View>
      <Button
        testID="welcome-adult"
        label="Pick my dates"
        onPress={() => {
          store.update((d) => ({ ...d, adult: true }));
          router.replace('/');
          // First thing: when are you free?
          router.push('/when');
        }}
      />
      <Text style={[type.caption, { color: c.ink3, textAlign: 'center', marginTop: 10 }]}>For ages 18 and up. Tapping confirms you are. No account needed.</Text>
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  brand: { flexDirection: 'row', alignItems: 'center', gap: 12 },
  icon: { width: 44, height: 44, borderRadius: 10 },
  sample: { marginTop: 28, borderRadius: 18, padding: 16, paddingBottom: 6, shadowOpacity: 0.12, shadowRadius: 14, shadowOffset: { width: 0, height: 6 }, elevation: 4 },
  row: { flexDirection: 'row', alignItems: 'center', gap: 12, paddingVertical: 8 },
  thumb: { width: 40, height: 40, borderRadius: 9, overflow: 'hidden' },
  fan: { height: 176, marginTop: 24, alignItems: 'center', justifyContent: 'center' },
  postcard: { position: 'absolute', width: 124, height: 156, borderRadius: 16, padding: 5, shadowOpacity: 0.18, shadowRadius: 12, shadowOffset: { width: 0, height: 6 }, elevation: 5 },
  postcardImage: { flex: 1, borderRadius: 12, overflow: 'hidden' },
});

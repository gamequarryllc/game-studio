import { useRouter } from 'expo-router';
import { ScrollView, Text, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { destination } from '@/domain/dataset';
import { addDays, rangeLabel } from '@/domain/weeks';
import { useDoc } from '@/state/store';
import { LEVEL_LABEL } from '@/ui/DestinationCard';
import { PAD, Row, SectionTitle } from '@/ui/kit';
import { type, useTheme } from '@/ui/theme';

// Your trips (weeks you said Interested, Planning or Going) and the places you saved.

export default function Saved() {
  const { c } = useTheme();
  const insets = useSafeAreaInsets();
  const router = useRouter();
  const doc = useDoc();
  const trips = Object.entries(doc.intents)
    .map(([key, intent]) => {
      const [id, week] = key.split('|');
      return { key, id, week, intent, dest: destination(id) };
    })
    .filter((t) => t.dest)
    .sort((a, b) => a.week.localeCompare(b.week) || a.dest!.name.localeCompare(b.dest!.name));
  const places = doc.saved.map((id) => destination(id)).filter((d) => d !== undefined);

  return (
    <ScrollView style={{ flex: 1, backgroundColor: c.page }} contentContainerStyle={{ paddingBottom: insets.bottom + 40 }}>
      {trips.length === 0 && places.length === 0 ? (
        <View style={{ paddingHorizontal: PAD, marginTop: 12 }} testID="saved-empty">
          <Text style={[type.title, { color: c.ink }]}>Nothing saved yet</Text>
          <Text style={[type.subhead, { color: c.ink2, marginTop: 4 }]}>Tap Interested on a destination, or its bookmark, and it shows up here.</Text>
        </View>
      ) : null}
      {trips.length > 0 ? (
        <>
          <SectionTitle style={{ marginTop: 8 }}>Your trips</SectionTitle>
          <View style={{ paddingHorizontal: PAD }}>
            {trips.map((t, i) => (
              <Row
                key={t.key}
                testID={`trip-${t.key}`}
                title={t.dest!.name}
                subtitle={`${LEVEL_LABEL[t.intent.level]}  ·  ${rangeLabel(t.week, addDays(t.week, 6))}${t.intent.cell ? '  ·  pin dropped' : ''}`}
                last={i === trips.length - 1}
                onPress={() => router.push({ pathname: '/place/[id]', params: { id: t.id, start: t.week, end: addDays(t.week, 6) } })}
              />
            ))}
          </View>
        </>
      ) : null}
      {places.length > 0 ? (
        <>
          <SectionTitle>Saved places</SectionTitle>
          <View style={{ paddingHorizontal: PAD }}>
            {places.map((d, i) => (
              <Row key={d.id} testID={`saved-${d.id}`} title={d.name} subtitle={d.state} last={i === places.length - 1} onPress={() => router.push({ pathname: '/place/[id]', params: { id: d.id } })} />
            ))}
          </View>
        </>
      ) : null}
      <SectionTitle>This app</SectionTitle>
      <View style={{ paddingHorizontal: PAD }}>
        <Row testID="open-about" title="Where the data comes from, and privacy" last onPress={() => router.push('/about')} />
      </View>
    </ScrollView>
  );
}

import { useRouter } from 'expo-router';
import { Linking, ScrollView, Text, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { DESTINATIONS, PERIODS, SOURCES } from '@/domain/dataset';
import { emptyDoc } from '@/domain/doc';
import { store } from '@/state/store';
import { confirm } from '@/ui/dialogs';
import { Note, PAD, Row, SectionTitle } from '@/ui/kit';
import { type, useTheme } from '@/ui/theme';

// Where the numbers come from, what is kept, and a way to wipe it.

export default function About() {
  const { c } = useTheme();
  const insets = useSafeAreaInsets();
  const router = useRouter();
  const confirmed = PERIODS.filter((p) => p.certainty === 'confirmed').length;
  const linked = SOURCES.filter((s) => s.url);
  return (
    <ScrollView style={{ flex: 1, backgroundColor: c.page }} contentContainerStyle={{ paddingBottom: insets.bottom + 40 }}>

      <SectionTitle style={{ marginTop: 8 }}>Where the rankings come from</SectionTitle>
      <View style={{ paddingHorizontal: PAD, gap: 10 }}>
        <Text style={[type.body, { color: c.ink }]}>
          {`${DESTINATIONS.length} U.S. destinations and ${PERIODS.length} busy periods from February to August 2027. ${confirmed} are confirmed dates from organisers; the rest are the usual pattern from past years and say so.`}
        </Text>
        <Note>Your dates rank a place higher when something big overlaps them. Confirmed dates count a little more than usual patterns. Packed, Busy and Some buzz are our read of how crowded it gets, not a head count.</Note>
      </View>

      <SectionTitle>Sources</SectionTitle>
      <View style={{ paddingHorizontal: PAD }}>
        {linked.map((s, i) => (
          <Row key={s.id} title={s.title} subtitle={s.publisher} last={i === linked.length - 1} onPress={() => void Linking.openURL(s.url)} />
        ))}
      </View>

      <SectionTitle>Your privacy</SectionTitle>
      <View style={{ paddingHorizontal: PAD }}>
        <Note>No account, no name. What you tap and where you drop a pin are kept on this phone. A pin is saved as an area of a few blocks, never the exact spot. When shared counts arrive, other people will only ever see totals and areas where at least three people dropped pins.</Note>
      </View>

      <SectionTitle>Start over</SectionTitle>
      <View style={{ paddingHorizontal: PAD }}>
        <Row
          testID="erase"
          title="Erase my answers and pins"
          destructive
          last
          onPress={() => {
            void confirm({ title: 'Erase everything?', message: 'Your saved places, answers and pins on this phone are removed.', confirmLabel: 'Erase', destructive: true }).then((ok) => {
              if (!ok) return;
              void store.replace({ ...emptyDoc(), adult: true });
              if (router.canDismiss()) router.dismissAll();
              router.replace('/');
            });
          }}
        />
      </View>
    </ScrollView>
  );
}

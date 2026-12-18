import { useRouter } from 'expo-router';
import { Linking, ScrollView, StyleSheet, Switch, Text, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { DESTINATIONS, PERIODS, SOURCES } from '@/domain/dataset';
import { emptyDoc, setRemindersOff, setSample } from '@/domain/doc';
import { askPermission, DELIVERS } from '@/platform/notify';
import { store, useDoc } from '@/state/store';
import { confirm } from '@/ui/dialogs';
import { Note, PAD, Row, SectionTitle } from '@/ui/kit';
import { type, useTheme } from '@/ui/theme';

// Where the numbers come from, what is kept, and a way to wipe it.

export default function About() {
  const { c } = useTheme();
  const insets = useSafeAreaInsets();
  const router = useRouter();
  const doc = useDoc();
  const confirmed = PERIODS.filter((p) => p.certainty === 'confirmed').length;
  const linked = SOURCES.filter((s) => s.url);
  return (
    <ScrollView contentInsetAdjustmentBehavior="automatic" style={{ flex: 1, backgroundColor: c.page }} contentContainerStyle={{ paddingBottom: insets.bottom + 40 }}>

      <SectionTitle style={{ marginTop: 8 }}>Preview</SectionTitle>
      <View style={[styles.switchRow, { marginHorizontal: PAD }]}>
        <View style={{ flex: 1 }}>
          <Text style={[type.body, { color: c.ink }]}>Sample crowd</Text>
          <Text style={[type.footnote, { color: c.ink2, marginTop: 2 }]}>Made-up counts and stays, to see the app busy.</Text>
        </View>
        <Switch
          testID="sample"
          value={doc.sample === true}
          trackColor={{ true: c.packed, false: c.sunk }}
          thumbColor="#FFFFFF"
          ios_backgroundColor={c.sunk}
          onValueChange={(on) => store.update((d) => setSample(d, on))}
        />
      </View>

      <SectionTitle>Notifications</SectionTitle>
      <View style={[styles.switchRow, { marginHorizontal: PAD }]}>
        <View style={{ flex: 1 }}>
          <Text style={[type.body, { color: c.ink }]}>Trip reminders</Text>
          <Text style={[type.footnote, { color: c.ink2, marginTop: 2 }]}>One nudge a month before.</Text>
        </View>
        <Switch
          testID="reminders"
          value={!doc.remindersOff}
          trackColor={{ true: c.packed, false: c.sunk }}
          thumbColor="#FFFFFF"
          ios_backgroundColor={c.sunk}
          onValueChange={(on) => {
            store.update((d) => setRemindersOff(d, !on));
            if (on) void askPermission();
          }}
        />
      </View>
      {!DELIVERS ? <Note style={{ paddingHorizontal: PAD, marginTop: 6 }}>Reminders only arrive in the iPhone app.</Note> : null}

      <SectionTitle>How places are ranked</SectionTitle>
      <View style={{ paddingHorizontal: PAD, gap: 10 }}>
        <Text style={[type.body, { color: c.ink }]}>
          {`${DESTINATIONS.length} destinations, ${PERIODS.length} busy periods, Feb to Aug 2027. ${confirmed} are confirmed dates; the rest are usual patterns.`}
        </Text>
        <Note>Big events on your dates push a place up. Packed, Busy and Some buzz are estimates, not head counts.</Note>
      </View>

      <SectionTitle>Sources</SectionTitle>
      <View style={{ paddingHorizontal: PAD }}>
        {linked.map((s, i) => (
          <Row key={s.id} title={s.title} subtitle={s.publisher} last={i === linked.length - 1} onPress={() => void Linking.openURL(s.url)} />
        ))}
      </View>

      <SectionTitle>Privacy</SectionTitle>
      <View style={{ paddingHorizontal: PAD }}>
        <Note>No account. Everything stays on this phone. Where you’d stay is kept as a rough area, never an exact spot.</Note>
      </View>

      <SectionTitle>Start over</SectionTitle>
      <View style={{ paddingHorizontal: PAD }}>
        <Row
          testID="erase"
          title="Erase my answers and spots"
          destructive
          last
          onPress={() => {
            void confirm({ title: 'Erase everything?', message: 'Removes your saved places, answers and spots.', confirmLabel: 'Erase', destructive: true }).then((ok) => {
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

const styles = StyleSheet.create({
  switchRow: { flexDirection: 'row', alignItems: 'center', gap: 12 },
});

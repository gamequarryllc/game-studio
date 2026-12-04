import { useRouter } from 'expo-router';
import { useState } from 'react';
import { ActivityIndicator, ScrollView, StyleSheet, TextInput, View } from 'react-native';

import { matchCities, type City } from '@/domain/cities';
import { CAN_SEARCH, locate, search } from '@/platform/geo';
import { requestFly } from '@/state/mapRequest';
import { Note, PAD, Row } from '@/ui/kit';
import { HAIRLINE, type, useTheme } from '@/ui/theme';

// Jump the map to a city: typed (looked up with Apple's geocoder on iPhone),
// picked from a short list, or wherever the phone is.

export default function FindScreen() {
  const { c } = useTheme();
  const router = useRouter();
  // These screens are modals: dismiss them, rather than stepping back through the tabs' history.
  const close = () => {
    if (router.canDismiss()) router.dismiss();
    else router.replace('/');
  };
  const [text, setText] = useState('');
  const [busy, setBusy] = useState(false);
  const [miss, setMiss] = useState(false);

  const go = (lat: number, lng: number) => {
    requestFly({ lat, lng, zoom: 12.6 });
    close();
  };

  const submit = async () => {
    const q = text.trim();
    if (!q) return;
    const listed = matchCities(q)[0];
    if (!CAN_SEARCH) {
      if (listed) go(listed.lat, listed.lng);
      else setMiss(true);
      return;
    }
    setBusy(true);
    setMiss(false);
    const hit = await search(q);
    setBusy(false);
    if (hit) go(hit.lat, hit.lng);
    else if (listed) go(listed.lat, listed.lng);
    else setMiss(true);
  };

  const list: City[] = matchCities(text);

  return (
    <ScrollView style={{ flex: 1, backgroundColor: c.page }} keyboardShouldPersistTaps="handled" contentContainerStyle={{ paddingBottom: 40 }} testID="find-screen">
      <View style={[styles.field, { backgroundColor: c.sunk }]}>
        <TextInput
          testID="find-input"
          autoFocus
          value={text}
          onChangeText={(t) => {
            setText(t);
            setMiss(false);
          }}
          onSubmitEditing={() => void submit()}
          placeholder={CAN_SEARCH ? 'A city, a neighbourhood, an address' : 'A city'}
          placeholderTextColor={c.ink3}
          returnKeyType="search"
          autoCorrect={false}
          style={[type.body, { color: c.ink, flex: 1, outlineStyle: 'none' } as object]}
        />
        {busy ? <ActivityIndicator color={c.ink2} /> : null}
      </View>
      {miss ? <Note style={{ marginHorizontal: PAD }}>Nothing found by that name.</Note> : null}
      <View style={{ marginHorizontal: PAD, marginTop: 12 }}>
        <Row
          title="Where I am"
          icon="locate"
          testID="find-here"
          onPress={async () => {
            const r = await locate();
            if (r.ok) go(r.lat, r.lng);
            else setMiss(true);
          }}
        />
        {list.map((city, i) => (
          <Row key={city.name} title={city.name} value={city.region} testID={`city-${city.name}`} last={i === list.length - 1} onPress={() => go(city.lat, city.lng)} />
        ))}
      </View>
      {!CAN_SEARCH ? <Note style={{ marginHorizontal: PAD }}>On iPhone any town or address can be typed here. The preview knows only these cities.</Note> : null}
      <View style={{ height: HAIRLINE }} />
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  field: { flexDirection: 'row', alignItems: 'center', marginHorizontal: PAD, marginTop: 14, borderRadius: 12, paddingHorizontal: 14, height: 48 },
});

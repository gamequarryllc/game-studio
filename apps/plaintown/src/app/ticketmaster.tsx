import { useRouter } from 'expo-router';
import { useState } from 'react';
import { Platform, ScrollView, StyleSheet, Text, TextInput, View } from 'react-native';

import { setSettings } from '@/domain/doc';
import { openLink } from '@/platform/navigate';
import { events } from '@/state/events';
import { store, useDoc } from '@/state/store';
import { Button, Note, PAD } from '@/ui/kit';
import { type, useTheme } from '@/ui/theme';

// The person's own free Ticketmaster key. It stays on this phone and goes
// only to Ticketmaster.

export default function TicketmasterScreen() {
  const { c } = useTheme();
  const router = useRouter();
  // These screens are modals: dismiss them, rather than stepping back through the tabs' history.
  const close = () => (router.canDismiss() ? router.dismiss() : router.replace('/'));
  const doc = useDoc();
  const [key, setKey] = useState(doc.settings.ticketmasterKey);
  const clean = key.trim();
  const valid = /^[A-Za-z0-9]{16,64}$/.test(clean);

  const save = (value: string) => {
    store.update((d) => setSettings(d, { ticketmasterKey: value, useTicketmaster: value !== '' }));
    events.invalidate();
    close();
  };

  return (
    <ScrollView style={{ flex: 1, backgroundColor: c.page }} contentContainerStyle={{ padding: PAD, gap: 14 }} keyboardShouldPersistTaps="handled" testID="tm-screen">
      <Text style={[type.body, { color: c.ink }]}>
        Ticketmaster lists concerts, comedy, sports and theatre almost everywhere. Its public data is free with a key of your own.
      </Text>
      <View style={{ gap: 6 }}>
        <Text style={[type.stamp, { color: c.ink2 }]}>Getting one</Text>
        <Text style={[type.subhead, { color: c.ink }]}>1. Make a free account at developer.ticketmaster.com.</Text>
        <Text style={[type.subhead, { color: c.ink }]}>2. Open My Apps. Copy the Consumer Key.</Text>
        <Text style={[type.subhead, { color: c.ink }]}>3. Paste it below.</Text>
      </View>
      <Button label="Open developer.ticketmaster.com" kind="secondary" icon="link" onPress={() => void openLink('https://developer.ticketmaster.com/')} />
      <TextInput
        testID="tm-input"
        value={key}
        onChangeText={setKey}
        placeholder="Consumer Key"
        placeholderTextColor={c.ink3}
        autoCapitalize="none"
        autoCorrect={false}
        style={[type.body, styles.input, { color: c.ink, backgroundColor: c.sunk, outlineStyle: 'none' } as object]}
      />
      {clean && !valid ? <Note style={{ marginTop: 0 }}>That does not look like a key: it is letters and digits, about 32 of them.</Note> : null}
      <Button label="Save the key" disabled={!valid} testID="tm-save" onPress={() => save(clean)} />
      {doc.settings.ticketmasterKey ? <Button label="Remove the key" kind="plain" testID="tm-remove" onPress={() => save('')} /> : null}
      <Note>The key is kept on this phone and sent only to Ticketmaster, with the middle of the map, when you look an area up.</Note>
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  input: { height: 50, borderRadius: 12, paddingHorizontal: 14, fontFamily: Platform.select({ ios: 'Menlo', default: 'monospace' }) },
});

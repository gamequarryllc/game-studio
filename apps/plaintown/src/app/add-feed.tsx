import { useRouter } from 'expo-router';
import { useState } from 'react';
import { ScrollView, StyleSheet, Text, TextInput, View } from 'react-native';

import { addFeed, cachePlaces, updateFeed } from '@/domain/doc';
import { feedTarget } from '@/domain/normalize';
import type { Feed } from '@/domain/types';
import { search as geocode } from '@/platform/geo';
import { success, warning } from '@/platform/haptics';
import { events, spanFrom } from '@/state/events';
import { store } from '@/state/store';
import { defaultFetch, SourceError } from '@/sources/http';
import { loadFeed } from '@/sources/sources';
import { Button, Note, PAD } from '@/ui/kit';
import { type, useTheme } from '@/ui/theme';

// Adding a calendar link. The link is tried straight away, so a wrong one is
// caught here rather than failing quietly on the map later.

const EXAMPLES = ['A public Google Calendar link', 'A webcal:// or .ics link ("Subscribe to calendar")', 'The events page of a WordPress site'];

export default function AddFeedScreen() {
  const { c } = useTheme();
  const router = useRouter();
  // These screens are modals: dismiss them, rather than stepping back through the tabs' history.
  const close = () => (router.canDismiss() ? router.dismiss() : router.replace('/'));
  const [url, setUrl] = useState('');
  const [name, setName] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  const target = feedTarget(url);

  const add = async () => {
    if (!target) return;
    setBusy(true);
    setError('');
    const feed: Feed = { id: `f${Date.now().toString(36)}`, url: url.trim(), name: name.trim() || new URL(target.url).hostname.replace(/^www\./, ''), kind: target.kind, addedAt: Date.now() };
    try {
      const res = await loadFeed(defaultFetch, feed, spanFrom(Date.now()), store.get().geocache, geocode);
      const named = name.trim() ? feed : { ...feed, name: res.name || feed.name };
      store.update((d) => updateFeed(cachePlaces(addFeed(d, named), res.found), named.id, { lastOkAt: Date.now(), lastCount: res.events.length }));
      events.invalidate();
      success();
      close();
    } catch (e) {
      warning();
      setError(e instanceof SourceError ? e.message : 'That link could not be read.');
    } finally {
      setBusy(false);
    }
  };

  return (
    <ScrollView style={{ flex: 1, backgroundColor: c.page }} contentContainerStyle={{ padding: PAD, gap: 12 }} keyboardShouldPersistTaps="handled" testID="add-feed-screen">
      <Text style={[type.body, { color: c.ink }]}>Paste a link to a group&apos;s calendar. Its events for the coming week show on the map.</Text>
      <View style={{ gap: 3 }}>
        {EXAMPLES.map((x) => (
          <Text key={x} style={[type.subhead, { color: c.ink2 }]}>
            {'–'} {x}
          </Text>
        ))}
      </View>
      <TextInput
        testID="feed-url"
        value={url}
        onChangeText={(t) => {
          setUrl(t);
          setError('');
        }}
        placeholder="https://"
        placeholderTextColor={c.ink3}
        autoCapitalize="none"
        autoCorrect={false}
        keyboardType="url"
        style={[type.body, styles.input, { color: c.ink, backgroundColor: c.sunk, outlineStyle: 'none' } as object]}
      />
      <TextInput
        testID="feed-name"
        value={name}
        onChangeText={setName}
        placeholder="Name (optional)"
        placeholderTextColor={c.ink3}
        style={[type.body, styles.input, { color: c.ink, backgroundColor: c.sunk, outlineStyle: 'none' } as object]}
      />
      {error ? (
        <Text style={[type.subhead, { color: c.red }]} testID="feed-error">
          {error}
        </Text>
      ) : null}
      <Button label="Add" busy={busy} disabled={!target} testID="feed-add" onPress={() => void add()} />
      <Note>Events without a street address can&apos;t go on the map and are left out. Big calendars fill in over a few refreshes while their places are looked up.</Note>
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  input: { height: 50, borderRadius: 12, paddingHorizontal: 14 },
});

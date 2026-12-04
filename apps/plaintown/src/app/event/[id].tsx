import { Stack, useLocalSearchParams, useRouter } from 'expo-router';
import { Platform, Pressable, ScrollView, Share, StyleSheet, Text, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { isSaved, toggleSaved } from '@/domain/doc';
import { when } from '@/domain/time';
import { success } from '@/platform/haptics';
import { navigate, openLink } from '@/platform/navigate';
import { useNow } from '@/state/clock';
import { findEvent, useEvents } from '@/state/events';
import { store, useDoc } from '@/state/store';
import { Icon, type IconName } from '@/ui/Icon';
import { Button, KindTag, PAD } from '@/ui/kit';
import { HAIRLINE, type, useTheme } from '@/ui/theme';

// One event: when, where, what it costs, what it says about itself, and the
// buttons that matter: Navigate, Save, the listing, Share.

function Fact({ icon, children, testID }: { icon: IconName; children: React.ReactNode; testID?: string }) {
  const { c } = useTheme();
  return (
    <View style={[styles.fact, { borderBottomColor: c.rule }]} testID={testID}>
      <Icon name={icon} size={17} color={c.ink2} style={{ marginTop: 2 }} />
      <View style={{ flex: 1 }}>{children}</View>
    </View>
  );
}

export default function EventScreen() {
  const { c } = useTheme();
  const insets = useSafeAreaInsets();
  const router = useRouter();
  const { id } = useLocalSearchParams<{ id: string }>();
  useEvents();
  const doc = useDoc();
  const now = useNow();
  const event = id ? findEvent(id) : undefined;

  if (!event) {
    return (
      <View style={{ flex: 1, padding: PAD, gap: 12, justifyContent: 'center' }}>
        <Text style={[type.displaySmall, { color: c.ink }]}>This event is gone</Text>
        <Text style={[type.body, { color: c.ink2 }]}>It is no longer listed by its source. Save events you want to keep: saved ones stay until the day after.</Text>
        <Button label="Back to the map" kind="secondary" onPress={() => (router.canGoBack() ? router.back() : router.replace('/'))} />
      </View>
    );
  }

  const saved = isSaved(doc, event.id);
  const place = [event.venue, event.address].filter(Boolean);

  return (
    <>
      <Stack.Screen options={{ title: '' }} />
      <ScrollView contentContainerStyle={{ paddingHorizontal: PAD, paddingBottom: insets.bottom + 120 }} testID="event-page">
        <KindTag category={event.category} style={{ marginTop: 6 }} />
        <Text style={[type.display, { color: c.ink, marginTop: 8 }]} testID="event-title">
          {event.title}
        </Text>

        <View style={[styles.facts, { borderTopColor: c.ink }]}>
          <Fact icon="clock" testID="event-when">
            <Text style={[type.title, { color: c.ink }]}>{when(event, now)}</Text>
          </Fact>
          {place.length ? (
            <Fact icon="pin" testID="event-where">
              {event.venue ? <Text style={[type.title, { color: c.ink }]}>{event.venue}</Text> : null}
              {event.address ? <Text style={[type.subhead, { color: c.ink2, marginTop: 1 }]}>{event.address}</Text> : null}
            </Fact>
          ) : null}
          {event.price ? (
            <Fact icon="ticket" testID="event-price">
              <Text style={[type.title, { color: c.ink }]}>{event.price}</Text>
            </Fact>
          ) : null}
        </View>

        {event.description ? (
          <Text style={[type.body, { color: c.ink, marginTop: 18 }]} testID="event-about">
            {event.description}
          </Text>
        ) : null}

        <View style={{ marginTop: 22, gap: 10 }}>
          {event.url ? <Button label="Open the listing" kind="secondary" icon="link" testID="event-link" onPress={() => void openLink(event.url!)} /> : null}
          <View style={{ flexDirection: 'row', gap: 10 }}>
            <Button
              label={saved ? 'Saved' : 'Save'}
              kind="secondary"
              icon={saved ? 'bookmarkFill' : 'bookmark'}
              testID="event-save"
              style={{ flex: 1 }}
              onPress={() => {
                success();
                store.update((d) => toggleSaved(d, event));
              }}
            />
            <Button
              label="Share"
              kind="secondary"
              icon="share"
              testID="event-share"
              style={{ flex: 1 }}
              onPress={() => {
                const text = [event.title, when(event, now), event.venue || event.address, event.url].filter(Boolean).join('\n');
                if (Platform.OS === 'web') void navigator.clipboard?.writeText(text).catch(() => {});
                else void Share.share({ message: text }).catch(() => {});
              }}
            />
          </View>
        </View>

        <Text style={[type.caption, { color: c.ink3, marginTop: 18 }]}>
          Listed by {event.sourceName}. Times and details can change; check the listing before you go.
        </Text>
      </ScrollView>

      {/* Navigate stays under the thumb. */}
      <View style={[styles.dock, { paddingBottom: insets.bottom + 12, backgroundColor: c.bar, borderTopColor: c.rule }]}>
        <Pressable
          accessibilityRole="button"
          testID="event-navigate"
          onPress={() => void navigate({ lat: event.lat, lng: event.lng, name: event.venue || event.title, address: event.address }, doc.settings.navApp)}
          style={({ pressed }) => [styles.nav, { backgroundColor: c.button, opacity: pressed ? 0.8 : 1 }]}>
          <Icon name="navigate" size={20} color={c.onButton} />
          <Text style={[type.title, { color: c.onButton, fontSize: 18 }]}>Navigate</Text>
        </Pressable>
      </View>
    </>
  );
}

const styles = StyleSheet.create({
  facts: { marginTop: 18, borderTopWidth: 2 },
  fact: { flexDirection: 'row', gap: 12, paddingVertical: 12, borderBottomWidth: HAIRLINE },
  dock: { position: 'absolute', left: 0, right: 0, bottom: 0, paddingTop: 12, paddingHorizontal: PAD, borderTopWidth: HAIRLINE },
  nav: { height: 54, borderRadius: 14, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 10 },
});

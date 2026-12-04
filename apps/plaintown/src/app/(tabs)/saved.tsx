import { useRouter } from 'expo-router';
import { useMemo } from 'react';
import { Platform, ScrollView, Text, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { dayName, endOf } from '@/domain/time';
import type { Event } from '@/domain/types';
import { useNow } from '@/state/clock';
import { useDoc } from '@/state/store';
import { EventRow } from '@/ui/EventRow';
import { Icon } from '@/ui/Icon';
import { PAD, Section } from '@/ui/kit';
import { type, useTheme } from '@/ui/theme';

// Saved events, by day. They stay until the day after they end.

export default function SavedScreen() {
  const { c } = useTheme();
  const insets = useSafeAreaInsets();
  const router = useRouter();
  const doc = useDoc();
  const now = useNow();

  const days = useMemo(() => {
    const upcoming = doc.saved.filter((e) => endOf(e) > now - 6 * 3_600_000).sort((a, b) => a.start - b.start);
    const groups: { label: string; events: Event[] }[] = [];
    for (const e of upcoming) {
      const label = dayName(e.allDay ? e.start + 43_200_000 : e.start, now);
      const last = groups[groups.length - 1];
      if (last && last.label === label) last.events.push(e);
      else groups.push({ label, events: [e] });
    }
    return groups;
  }, [doc.saved, now]);

  return (
    <ScrollView style={{ flex: 1, backgroundColor: c.page }} contentContainerStyle={{ paddingTop: insets.top + 12, paddingBottom: 120 }} testID="saved-screen">
      <Text accessibilityRole="header" style={[type.display, { color: c.ink, marginHorizontal: PAD }]}>
        Saved
      </Text>
      {days.length === 0 ? (
        <View style={{ marginHorizontal: PAD, marginTop: 24, gap: 10 }} testID="saved-empty">
          <Icon name="bookmark" size={28} color={c.ink3} />
          <Text style={[type.title, { color: c.ink }]}>Nothing saved</Text>
          <Text style={[type.subhead, { color: c.ink2 }]}>Tap the bookmark on an event to keep it here, with its directions one tap away.</Text>
        </View>
      ) : (
        days.map((g) => (
          <Section key={g.label} title={g.label}>
            {g.events.map((e, i) => (
              <EventRow key={e.id} event={e} now={now} last={i === g.events.length - 1} testID={`saved-${e.id}`} onPress={() => router.push({ pathname: '/event/[id]', params: { id: e.id } })} />
            ))}
          </Section>
        ))
      )}
      {Platform.OS === 'web' ? <View style={{ height: 40 }} /> : null}
    </ScrollView>
  );
}

import { useRouter } from 'expo-router';
import { useMemo } from 'react';
import { FlatList, ScrollView, Text, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { DESTINATIONS, PERIODS } from '@/domain/dataset';
import { intentKey } from '@/domain/doc';
import { rankWeek, type VibeFilter } from '@/domain/rank';
import { weekLabel } from '@/domain/weeks';
import { selection, useSelection } from '@/state/selection';
import { useDoc } from '@/state/store';
import { DestinationCard } from '@/ui/DestinationCard';
import { Chip, PAD } from '@/ui/kit';
import { type, useTheme } from '@/ui/theme';
import { WeekStrip } from '@/ui/WeekStrip';

// The main screen: pick a week on the strip, see where people are going.

const VIBES: { key: VibeFilter; label: string }[] = [
  { key: 'all', label: 'Everything' },
  { key: 'college', label: 'Spring break' },
  { key: 'festival', label: 'Festivals' },
  { key: 'nightlife', label: 'Nightlife' },
  { key: 'sports', label: 'Big games' },
];

export default function Weeks() {
  const { c } = useTheme();
  const insets = useSafeAreaInsets();
  const router = useRouter();
  const doc = useDoc();
  const { week, vibe } = useSelection();
  const ranked = useMemo(() => rankWeek(DESTINATIONS, PERIODS, week, vibe), [week, vibe]);

  const header = (
    <View style={{ paddingTop: insets.top + 12 }}>
      <View style={{ paddingHorizontal: PAD }}>
        <Text style={[type.label, { color: c.ink2 }]}>THE WEEK OF</Text>
        <Text testID="week-title" style={[type.display, { color: c.ink, marginTop: 2 }]}>
          {weekLabel(week)}
        </Text>
      </View>
      <View style={{ marginTop: 14 }}>
        <WeekStrip week={week} onPick={(w) => selection.set({ week: w })} />
      </View>
      <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ paddingHorizontal: PAD, gap: 8 }} style={{ marginTop: 14, marginBottom: 6 }}>
        {VIBES.map((v) => (
          <Chip key={v.key} testID={`vibe-${v.key}`} label={v.label} selected={vibe === v.key} onPress={() => selection.set({ vibe: v.key })} />
        ))}
      </ScrollView>
    </View>
  );

  return (
    <FlatList
      style={{ flex: 1, backgroundColor: c.page }}
      contentContainerStyle={{ paddingBottom: insets.bottom + 90 }}
      data={ranked}
      keyExtractor={(r) => r.destination.id}
      ListHeaderComponent={header}
      ListEmptyComponent={
        <View style={{ padding: PAD, paddingTop: 32 }} testID="empty-week">
          <Text style={[type.title, { color: c.ink }]}>Nothing like that this week</Text>
          <Text style={[type.subhead, { color: c.ink2, marginTop: 4 }]}>Try another week on the strip, or switch to Everything.</Text>
        </View>
      }
      renderItem={({ item, index }) => (
        <DestinationCard
          ranked={item}
          place={index + 1}
          mine={doc.intents[intentKey(item.destination.id, week)]?.level}
          onPress={() => router.push({ pathname: '/place/[id]', params: { id: item.destination.id, week } })}
        />
      )}
    />
  );
}

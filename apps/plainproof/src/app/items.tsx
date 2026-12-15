import { Stack, useLocalSearchParams, useRouter } from 'expo-router';
import { useState } from 'react';
import { FlatList, Platform, Pressable, ScrollView, StyleSheet, Text, TextInput, View } from 'react-native';

import { formatMoney } from '@/domain/money';
import { findItems, hasValue, homeSummary, itemTotalCents, plural, type ItemFilter, type ItemSort } from '@/domain/selectors';
import type { Item } from '@/domain/types';
import { tap } from '@/platform/haptics';
import { openNewItem } from '@/state/nav';
import { useDoc } from '@/state/store';
import { Icon } from '@/ui/Icon';
import { pick } from '@/ui/PickSheet';
import { Button, Chip, EmptyState, Thumb } from '@/ui/kit';
import { HAIRLINE, NO_OUTLINE, radius, space, type, useTheme } from '@/ui/theme';
import { column } from '@/ui/layout';

const FILTERS: ItemFilter[] = ['all', 'no-photo', 'no-value', 'no-serial'];
const SORT_LABELS: Record<ItemSort, string> = { recent: 'Newest first', value: 'Most valuable first', name: 'Name, A to Z' };

// Every item in the place, in one list to search and filter. Opened from the search bar at the top of Rooms, and from
// the "no photo" / "no value" shortcuts there, which arrive with their filter picked.

const isFilter = (v: unknown): v is ItemFilter => typeof v === 'string' && (FILTERS as string[]).includes(v);

export default function ItemsScreen() {
  const { c } = useTheme();
  const router = useRouter();
  const doc = useDoc();
  const params = useLocalSearchParams<{ filter?: string; focus?: string }>();
  const [query, setQuery] = useState('');
  const [sort, setSort] = useState<ItemSort>('recent');
  const [filter, setFilter] = useState<ItemFilter>('all');
  // Arriving from a "worth filling in" shortcut on Rooms picks that filter once.
  const [seenParam, setSeenParam] = useState<string | undefined>(undefined);
  if (params.filter !== seenParam) {
    setSeenParam(params.filter);
    if (isFilter(params.filter)) setFilter(params.filter);
  }

  const summary = homeSummary(doc);
  const currency = doc.settings.currency;
  const roomNames = new Map(doc.rooms.map((r) => [r.id, r.name]));
  const items = findItems(doc, { query, filter, sort });
  const counts: Record<ItemFilter, number> = {
    all: summary.count,
    'no-photo': summary.count - summary.withPhoto,
    'no-value': summary.count - summary.withValue,
    'no-serial': summary.missingSerial,
  };
  const labels: Record<ItemFilter, string> = { all: 'All', 'no-photo': 'No photo', 'no-value': 'No value', 'no-serial': 'Missing serial' };

  const pickSort = async () => {
    const picked = await pick<ItemSort>({ title: 'Sort items', choices: (Object.keys(SORT_LABELS) as ItemSort[]).map((k) => ({ key: k, label: SORT_LABELS[k] })), selected: sort });
    if (picked) setSort(picked);
  };

  const header = (
    <View>
      <Stack.Screen
        options={{
          headerRight: () => (
            <Pressable testID="items-add" accessibilityRole="button" accessibilityLabel="Add an item" hitSlop={12} onPress={() => openNewItem(router)} style={{ paddingHorizontal: space.s, paddingVertical: 6 }}>
              <Icon name="add" size={22} color={c.green} />
            </Pressable>
          ),
        }}
      />
      {summary.count > 0 ? (
        <>
          <View style={[styles.search, { backgroundColor: c.sunk }]}>
            <Icon name="search" size={17} color={c.ink2} />
            <TextInput
              testID="items-search"
              accessibilityLabel="Search items"
              value={query}
              onChangeText={setQuery}
              placeholder="Name, brand, serial number"
              placeholderTextColor={c.ink2}
              selectionColor={c.green}
              autoCorrect={false}
              autoCapitalize="none"
              returnKeyType="search"
              // Arriving from the search bar on Rooms: the keyboard is up, ready to type.
              autoFocus={params.focus === '1'}
              clearButtonMode="while-editing"
              style={[type.body, NO_OUTLINE, { flex: 1, color: c.ink, paddingVertical: 0 }]}
            />
            {query !== '' && Platform.OS !== 'ios' ? (
              <Pressable accessibilityRole="button" accessibilityLabel="Clear search" hitSlop={10} onPress={() => setQuery('')}>
                <Icon name="clear" size={17} color={c.ink3} />
              </Pressable>
            ) : null}
          </View>
          <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.chips} keyboardShouldPersistTaps="handled">
            {FILTERS.map((f) => (
              <Chip key={f} testID={`filter-${f}`} label={labels[f]} count={f === 'all' ? undefined : counts[f]} selected={filter === f} onPress={() => setFilter(f)} />
            ))}
          </ScrollView>
          <View style={[styles.meta, items.length === 0 ? { display: 'none' } : null]}>
            <Text testID="items-count" style={[type.footnote, { color: c.ink2, flex: 1 }]}>
              {query || filter !== 'all' ? `${plural(items.length, 'item')} found` : plural(items.length, 'item')}
            </Text>
            <Pressable
              testID="items-sort"
              accessibilityRole="button"
              accessibilityLabel={`Sort: ${SORT_LABELS[sort]}`}
              hitSlop={10}
              onPress={() => {
                tap();
                void pickSort();
              }}
              style={{ flexDirection: 'row', alignItems: 'center', gap: 4 }}>
              <Icon name="sort" size={13} color={c.green} />
              <Text style={[type.footnote, { color: c.green, fontWeight: '600' }]}>{SORT_LABELS[sort]}</Text>
            </Pressable>
          </View>
        </>
      ) : null}
    </View>
  );

  const renderItem = ({ item, index }: { item: Item; index: number }) => {
    const first = index === 0;
    const last = index === items.length - 1;
    return (
      <Pressable
        testID={`item-${item.name}`}
        accessibilityRole="button"
        onPress={() => {
          tap();
          router.push({ pathname: '/item/[id]', params: { id: item.id } });
        }}
        style={({ pressed }) => [
          styles.row,
          {
            backgroundColor: pressed ? c.sunk : c.card,
            borderColor: c.rule,
            borderTopLeftRadius: first ? radius.m : 0,
            borderTopRightRadius: first ? radius.m : 0,
            borderBottomLeftRadius: last ? radius.m : 0,
            borderBottomRightRadius: last ? radius.m : 0,
            borderTopWidth: first ? HAIRLINE : 0,
            borderBottomWidth: HAIRLINE,
          },
        ]}>
        <Thumb photoId={item.photos[0]?.id} size={46} />
        <View style={{ flex: 1, minWidth: 0 }}>
          <Text style={[type.body, { color: c.ink }]} numberOfLines={1}>
            {item.name}
          </Text>
          <View style={{ flexDirection: 'row', alignItems: 'baseline', gap: space.s, marginTop: 1 }}>
            <Text style={[type.footnote, { color: c.ink2, flex: 1 }]} numberOfLines={1}>
              {roomNames.get(item.roomId) ?? ''}
              {item.quantity > 1 ? ` · ${item.quantity} of them` : ''}
            </Text>
            <Text style={[type.subhead, type.tabular, { color: hasValue(item) ? c.ink : c.amber }]} numberOfLines={1}>
              {hasValue(item) ? formatMoney(itemTotalCents(item), currency, { whole: true }) : 'No value'}
            </Text>
          </View>
        </View>
      </Pressable>
    );
  };

  return (
    <FlatList
      testID="items-screen"
      style={{ flex: 1, backgroundColor: c.paper }}
      contentInsetAdjustmentBehavior="automatic"
      contentContainerStyle={[column, { paddingTop: space.m, paddingBottom: space.huge + 34 }]}
      data={items}
      keyExtractor={(item) => item.id}
      renderItem={renderItem}
      ListHeaderComponent={header}
      ListEmptyComponent={
        summary.count === 0 ? (
          <EmptyState
            icon="tabItems"
            title="Nothing filed yet"
            body="Everything you add shows up here, in one list you can search."
            action={<Button testID="items-add-first" label="Add your first item" icon="add" onPress={() => openNewItem(router)} />}
          />
        ) : (
          <EmptyState
            icon="search"
            title={query ? `No results for “${query}”` : 'Nothing to fix here'}
            body={query ? (filter === 'all' ? 'Try a brand, a model or a serial number.' : 'Nothing with this filter matches. Try All.') : 'Every item passes this check.'}
          />
        )
      }
      keyboardShouldPersistTaps="handled"
      keyboardDismissMode="on-drag"
      initialNumToRender={14}
      windowSize={9}
    />
  );
}

const styles = StyleSheet.create({
  search: { flexDirection: 'row', alignItems: 'center', gap: space.s, marginHorizontal: space.xl, height: 38, borderRadius: 10, paddingHorizontal: 10 },
  chips: { gap: space.s, paddingHorizontal: space.xl, paddingTop: space.m },
  meta: { flexDirection: 'row', alignItems: 'center', marginHorizontal: space.xl + space.xs, marginTop: space.l, marginBottom: space.s },
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: space.m,
    marginHorizontal: space.xl,
    paddingHorizontal: space.m,
    paddingVertical: 10,
    borderLeftWidth: HAIRLINE,
    borderRightWidth: HAIRLINE,
  },
});

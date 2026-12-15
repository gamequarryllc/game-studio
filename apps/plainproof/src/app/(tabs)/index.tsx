import { useRouter } from 'expo-router';
import { useState } from 'react';
import { Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';

import { addRoom } from '@/domain/actions';
import { currentPlace, placeName, totalItems } from '@/domain/library';
import { FREE_ITEM_LIMIT, freeItemsLeft } from '@/domain/limits';
import { formatMoney } from '@/domain/money';
import { backupState, homeSummary, plural, roomSummaries } from '@/domain/selectors';
import { usePro } from '@/pro/pro';
import { openNewItem } from '@/state/nav';
import { store, useDoc, useLibrary } from '@/state/store';
import { FolderCard } from '@/ui/FolderCard';
import { ask } from '@/ui/dialogs';
import { Button, FittedTabScreen, RoundButton } from '@/ui/kit';
import { Icon, roomIconName } from '@/ui/Icon';
import { useLayout } from '@/ui/layout';
import { RoomDeck, type DeckRoom } from '@/ui/RoomDeck';
import { space, type, useTheme } from '@/ui/theme';

export default function RoomsTab() {
  const { c } = useTheme();
  const router = useRouter();
  const doc = useDoc();
  const { isPro } = usePro();
  const summary = homeSummary(doc);
  const rooms = roomSummaries(doc);
  const currency = doc.settings.currency;
  const library = useLibrary();
  // The free version counts every item in every place.
  const held = totalItems(library);
  const left = freeItemsLeft(held, isPro);
  // The screen is laid out to fit, with nothing to scroll but the drawer: the plate, then the drawer in the height that is left.
  const [drawerRoom, setDrawerRoom] = useState<number | null>(null);
  const { split } = useLayout();

  // The rooms as the folders in the drawer. A room whose things have no value says so in amber instead of showing "$0".
  const folders: DeckRoom[] = rooms.map((r) => ({
    id: r.room.id,
    name: r.room.name,
    icon: roomIconName(r.room.icon),
    count: r.count,
    line: r.count === 0 ? 'Nothing here yet' : r.valued === 0 ? `${plural(r.count, 'item')} · no value yet` : plural(r.count, 'item'),
    lineTone: r.count > 0 && r.valued === 0 ? 'amber' : 'muted',
    value: r.valued === 0 ? undefined : formatMoney(r.totalCents, currency, { whole: true }),
  }));

  const newRoom = async () => {
    const name = await ask({ title: 'New room', placeholder: 'Guest room, shed, storage unit', confirmLabel: 'Add' });
    if (name?.trim()) store.update((d, now) => addRoom(d, name, now).doc);
  };

  // Gaps worth filling in, as short as they can be said. Each opens the list of every item with those items listed.
  const gaps: { key: 'no-photo' | 'no-value' | 'no-serial'; text: string; said: string }[] = [];
  const noPhoto = summary.count - summary.withPhoto;
  const noValue = summary.count - summary.withValue;
  if (noPhoto > 0) gaps.push({ key: 'no-photo', text: `${noPhoto} no photo`, said: noPhoto === 1 ? '1 item has no photo' : `${noPhoto} items have no photo` });
  if (noValue > 0) gaps.push({ key: 'no-value', text: `${noValue} no value`, said: noValue === 1 ? '1 item has no value' : `${noValue} items have no value` });
  if (summary.missingSerial > 0) {
    gaps.push({
      key: 'no-serial',
      text: `${summary.missingSerial} no serial`,
      said: summary.missingSerial === 1 ? '1 item is missing a serial number' : `${summary.missingSerial} items are missing a serial number`,
    });
  }

  // The one gap that can undo all the others: the only copy is on a phone that can be lost with the home.
  const backup = backupState(doc);
  const backupDue = backup === 'never' || backup === 'behind';
  const chip = ({ pressed }: { pressed: boolean }) => ({
    flexDirection: 'row' as const,
    alignItems: 'center' as const,
    gap: 3,
    paddingVertical: 4,
    paddingLeft: 9,
    paddingRight: 6,
    borderRadius: 999,
    backgroundColor: c.amberSoft,
    opacity: pressed ? 0.7 : 1,
  });

  // Under the drawer: the free-version line when there is one.
  const under = left !== null ? 24 : 0;

  // The plate and the two add buttons, then the drawer under them. On a wide window wider than tall (an iPad on its
  // side, the iPhone Duo open) they sit side by side instead, so the drawer keeps the full height.
  const top = (
    <>
      {summary.count > 0 ? (
        // Every item in every room, to find one: opens the list with the keyboard up.
        <Pressable
          testID="rooms-search"
          accessibilityRole="button"
          accessibilityLabel="Search all items"
          onPress={() => router.push({ pathname: '/items', params: { focus: '1' } })}
          style={({ pressed }) => [styles.search, { backgroundColor: c.sunk, opacity: pressed ? 0.7 : 1 }]}>
          <Icon name="search" size={17} color={c.ink2} />
          <Text style={[type.body, { color: c.ink2, flex: 1 }]} numberOfLines={1}>
            Search all items
          </Text>
        </Pressable>
      ) : null}
      <FolderCard
        plate
        compact
        label={placeName(currentPlace(library))}
        summary={summary}
        currency={currency}
        footer={
          gaps.length > 0 || backupDue ? (
            // One row, however narrow the phone: it slides sideways sooner than it wraps and pushes the drawer down.
            <ScrollView horizontal showsHorizontalScrollIndicator={false} style={{ marginTop: space.m, marginHorizontal: -space.l }} contentContainerStyle={{ gap: 6, paddingHorizontal: space.l }}>
              {backupDue ? (
                <Pressable
                  testID="gap-backup"
                  accessibilityRole="button"
                  accessibilityLabel={backup === 'never' ? 'This inventory has not been backed up' : 'There are changes since the last backup'}
                  hitSlop={6}
                  onPress={() => router.push({ pathname: '/settings', params: { show: 'backup', at: String(Date.now()) } })}
                  style={chip}>
                  <Icon name="backup" size={11} color={c.amber} />
                  <Text style={[type.caption, { color: c.amber, fontWeight: '600' }]}>{backup === 'never' ? 'Not backed up' : 'Backup out of date'}</Text>
                  <Icon name="chevron" size={9} color={c.amber} />
                </Pressable>
              ) : null}
              {gaps.map((g) => (
                <Pressable
                  key={g.key}
                  testID={`gap-${g.key}`}
                  accessibilityRole="button"
                  accessibilityLabel={g.said}
                  hitSlop={6}
                  onPress={() => router.push({ pathname: '/items', params: { filter: g.key } })}
                  style={chip}>
                  <Text style={[type.caption, type.tabular, { color: c.amber, fontWeight: '600' }]}>{g.text}</Text>
                  <Icon name="chevron" size={9} color={c.amber} />
                </Pressable>
              ))}
            </ScrollView>
          ) : undefined
        }
        whenEmpty={
          <>
            <Text style={[type.subhead, { color: c.ink2, marginBottom: space.l }]}>Start with what would cost most to replace.</Text>
            <Button testID="add-first-item" label="Add your first item" icon="add" onPress={() => openNewItem(router)} />
          </>
        }
      />

      {/* The two ways to add, always in plain sight under the summary: an item (the main thing this screen is for, and not
          only as the + up top) and a room. With nothing added yet the card above already holds "Add your first item". */}
      <View style={styles.adds}>
        {summary.count > 0 ? <Button testID="add-item-main" label="Add an item" icon="add" onPress={() => openNewItem(router)} style={styles.addItem} /> : null}
        <Button testID="add-room" kind="soft" icon="add" label="Add a room" onPress={newRoom} style={styles.addRoom} />
      </View>
    </>
  );
  const drawer = (
    <>
      {/* Whatever height is left belongs to the drawer; the row under it keeps its own. */}
      <View style={{ flex: 1, minHeight: 0 }} onLayout={(e) => setDrawerRoom(Math.floor(e.nativeEvent.layout.height))}>
        {drawerRoom === null ? null : (
          <RoomDeck rooms={folders} room={drawerRoom - under - space.m} onOpen={(id) => router.push({ pathname: '/room/[id]', params: { id } })} />
        )}
        {left !== null ? (
          <Text testID="free-note" style={[type.footnote, { color: c.ink2, textAlign: 'center', marginHorizontal: space.xxl }]} numberOfLines={1}>
            {left === 0 ? `The free version is full at ${FREE_ITEM_LIMIT} items. ` : `Free version: ${held} of ${FREE_ITEM_LIMIT} items used. `}
            <Text accessibilityRole="link" style={{ color: c.green, fontWeight: '600' }} onPress={() => router.push('/pro')}>
              See Pro
            </Text>
          </Text>
        ) : null}
      </View>
    </>
  );

  return (
    <FittedTabScreen
      testID="rooms-screen"
      wide={split}
      title="Rooms"
      action={
        <View style={{ flexDirection: 'row', gap: space.s }}>
          <RoundButton testID="places" icon="cabinets" label="Places" onPress={() => router.push('/places')} />
          <RoundButton testID="add-item" icon="add" label="Add an item" onPress={() => openNewItem(router)} />
        </View>
      }>
      {split ? (
        <View style={styles.split}>
          <View testID="rooms-side" style={styles.side}>
            {top}
          </View>
          <View style={{ flex: 1, minWidth: 0 }}>{drawer}</View>
        </View>
      ) : (
        <>
          {top}
          {drawer}
        </>
      )}
    </FittedTabScreen>
  );
}

const styles = StyleSheet.create({
  split: { flex: 1, flexDirection: 'row', gap: space.l },
  side: { width: '40%', maxWidth: 420 },
  adds: { flexDirection: 'row', gap: space.s, marginHorizontal: space.xl, marginTop: space.s },
  addItem: { flex: 1.3, minHeight: 44, paddingHorizontal: space.m },
  addRoom: { flex: 1, minHeight: 44, paddingHorizontal: space.m },
  search: { flexDirection: 'row', alignItems: 'center', gap: space.s, marginHorizontal: space.xl, marginBottom: space.m, height: 38, borderRadius: 10, paddingHorizontal: 10 },
});

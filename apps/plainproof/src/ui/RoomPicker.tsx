import { useState } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';

import { iconForRoomName, type RoomSeed } from '@/domain/actions';
import { tap } from '@/platform/haptics';

import { ask } from './dialogs';
import { Icon, roomIconName } from './Icon';
import { space, type, useTheme } from './theme';

// "Which rooms do you have?": tiles to tick, plus "Add your own". The first-run
// setup asks it for the first home, and adding a place asks it again with the
// rooms that fit that kind of place.

export function useRoomPicker(suggested: readonly RoomSeed[], preselected: readonly string[]) {
  const [picked, setPicked] = useState<Set<string>>(() => new Set(preselected));
  // Rooms the person named themselves, shown after the suggestions and picked from the start.
  const [own, setOwn] = useState<RoomSeed[]>([]);
  const tiles: readonly RoomSeed[] = [...suggested, ...own];

  const toggle = (name: string) => {
    tap();
    setPicked((prev) => {
      const next = new Set(prev);
      if (next.has(name)) next.delete(name);
      else next.add(name);
      return next;
    });
  };

  const addOwn = async () => {
    const typed = await ask({ title: 'Add a room', placeholder: 'Guest room, porch, studio', confirmLabel: 'Add' });
    const name = typed?.trim().replace(/\s+/g, ' ').slice(0, 60);
    if (!name) return;
    tap();
    // A name already on a tile picks that tile instead of making a second one.
    const existing = tiles.find((r) => r.name.toLowerCase() === name.toLowerCase());
    if (!existing) setOwn((prev) => [...prev, { name, icon: iconForRoomName(name) }]);
    setPicked((prev) => new Set(prev).add(existing ? existing.name : name));
  };

  return { tiles, picked, toggle, addOwn, seeds: tiles.filter((r) => picked.has(r.name)) };
}

export type RoomPickerState = ReturnType<typeof useRoomPicker>;

export function RoomTiles({ state }: { state: RoomPickerState }) {
  const { c } = useTheme();
  return (
    <View style={styles.rooms}>
      {state.tiles.map((r) => {
        const on = state.picked.has(r.name);
        return (
          <Pressable
            key={r.name}
            testID={`pick-${r.name}`}
            accessibilityRole="checkbox"
            accessibilityState={{ checked: on }}
            onPress={() => state.toggle(r.name)}
            style={[styles.room, { backgroundColor: on ? c.greenSoft : c.card, borderColor: on ? c.green : c.rule }]}>
            <Icon name={roomIconName(r.icon)} size={26} color={on ? c.green : c.ink2} />
            <Text style={[type.subhead, styles.roomName, { color: on ? c.green : c.ink, fontWeight: on ? '600' : '400' }]} numberOfLines={1}>
              {r.name}
            </Text>
            {on ? (
              <View style={[styles.roomCheck, { backgroundColor: c.green }]}>
                <Icon name="check" size={11} color={c.onGreen} />
              </View>
            ) : null}
          </Pressable>
        );
      })}
      <Pressable
        testID="pick-add-own"
        accessibilityRole="button"
        accessibilityLabel="Add your own room"
        onPress={() => void state.addOwn()}
        style={[styles.room, styles.roomAdd, { borderColor: c.rule }]}>
        <Icon name="add" size={26} color={c.green} />
        <Text style={[type.subhead, styles.roomName, { color: c.green, fontWeight: '600' }]} numberOfLines={1}>
          Add your own
        </Text>
      </Pressable>
    </View>
  );
}

/** What the button under the tiles says. */
export function roomCountLabel(count: number, verb = 'Start with'): string {
  if (count === 0) return 'Pick at least one room';
  return count === 1 ? `${verb} 1 room` : `${verb} ${count} rooms`;
}

const styles = StyleSheet.create({
  rooms: { marginTop: space.xl, flexDirection: 'row', flexWrap: 'wrap', gap: space.s },
  // Two tiles to a row: the gap is taken off the pair, so they share the width exactly.
  room: { flexBasis: '47%', flexGrow: 1, alignItems: 'center', justifyContent: 'center', gap: 6, height: 78, borderRadius: 14, borderWidth: 1, paddingHorizontal: space.s },
  roomName: { textAlign: 'center', alignSelf: 'stretch' },
  roomAdd: { borderStyle: 'dashed', backgroundColor: 'transparent' },
  roomCheck: { position: 'absolute', top: 8, right: 8, width: 18, height: 18, borderRadius: 9, alignItems: 'center', justifyContent: 'center' },
});

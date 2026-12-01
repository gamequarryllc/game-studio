import { useRouter } from 'expo-router';
import { useState } from 'react';
import { Pressable, StyleSheet, Switch, Text, TextInput, View } from 'react-native';

import { clockLabel, clockLabelOf, dayWord, nextRecharge } from '@/domain/day';
import { DEFAULT_MORNING, MORNING_ITEM_MAX, MORNING_MOST, MORNING_PRESETS, MORNING_SUMS, isPreset, morningChosenOn, morningItems, toggleItem, withOwnItem, type MorningTask } from '@/domain/morning';
import { tap } from '@/platform/haptics';
import { usePro } from '@/pro/pro';
import { store } from '@/state/store';
import { Icon } from '@/ui/icons';
import { BigButton, Card, Label, Lead, Page, Pills, ProBadge, Title } from '@/ui/kit';
import { MorningPicture } from '@/ui/MorningPicture';
import { c } from '@/ui/theme';
import { useDay } from '@/ui/useDay';

// Settings > Do more > Morning: the morning check-in (src/domain/morning.ts).
// After the recharge, apps stay locked until the morning's list is ticked off,
// or a few sums are solved. A switch, a picture of the morning's screen, the
// task, and the list. The ready-made items are free; an item of one's own is
// Pro (the owner, 2026-11-27).

export default function MorningSetup() {
  // Asks the store as it draws whether this morning is waiting: never kept from an earlier drawing.
  'use no memo';
  const router = useRouter();
  const isPro = usePro().isPro;
  const { settings, now, accent } = useDay();
  const morning = settings.morning ?? DEFAULT_MORNING;
  const items = morning.items;
  const [own, setOwn] = useState('');
  const [adding, setAdding] = useState(false);
  const recharge = nextRecharge(now, settings.rechargeMinute);
  const startDay = dayWord(recharge, now);
  // Off waits for the recharge, as Second thought's does (morning.ts, `morningSwitch`): the switch shows what was chosen.
  const chosenOn = morningChosenOn(morning);
  const starts = `${startDay === 'today' ? 'Today' : startDay === 'tomorrow' ? 'Tomorrow' : `On ${startDay}`} at ${clockLabelOf(recharge)}`;
  const full = items.length >= MORNING_MOST;
  const shown = morningItems(morning, isPro);

  const addOwn = () => {
    const next = withOwnItem(items, own);
    if (next.length !== items.length) store.setMorning({ items: next });
    setOwn('');
    setAdding(false);
  };

  return (
    <Page header top={8}>
      <Title>Morning check-in</Title>
      <Lead>Your apps stay locked after the recharge until you’ve done your morning.</Lead>

      <Card>
        <View style={styles.master}>
          <View style={{ flex: 1 }}>
            <Text style={[styles.state, chosenOn ? { color: accent } : null]}>{chosenOn ? 'On' : 'Off'}</Text>
            <Text style={styles.hint}>{morning.offAtRecharge ? `On until ${clockLabel(settings.rechargeMinute)}, then off` : chosenOn ? `${store.morningDue() ? 'Waiting for you now' : starts}` : 'Apps open as usual in the morning'}</Text>
          </View>
          <Switch
            accessibilityLabel="Morning check-in"
            value={chosenOn}
            onValueChange={(next) => {
              tap();
              store.switchMorning(next);
            }}
            trackColor={{ false: '#39393D', true: accent }}
            thumbColor="#FFFFFF"
            ios_backgroundColor="#39393D"
            style={{ alignSelf: 'center' }}
            {...({ activeThumbColor: '#FFFFFF' } as object)}
          />
        </View>
      </Card>

      <MorningPicture task={morning.task} items={shown} />

      <Card style={{ paddingTop: 14, paddingBottom: 16, gap: 10 }}>
        <Label>To open your apps</Label>
        <Pills<MorningTask>
          options={[
            { value: 'list', label: 'Tick my list' },
            { value: 'sums', label: `${MORNING_SUMS} sums` },
          ]}
          chosen={morning.task}
          accent={accent}
          onChange={(task) => store.setMorning({ task })}
        />
      </Card>

      {morning.task === 'list' ? (
        <Card style={{ paddingTop: 14, paddingBottom: 16, gap: 12 }}>
          <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'baseline' }}>
            <Label>Your list</Label>
            <Text style={styles.count}>
              {items.length} of {MORNING_MOST}
            </Text>
          </View>
          <View style={styles.chips}>
            {[...MORNING_PRESETS, ...items.filter((i) => !isPreset(i))].map((item) => {
              const on = items.includes(item);
              const ownItem = !isPreset(item);
              const disabled = !on && full;
              return (
                <Pressable
                  key={item}
                  accessibilityRole="checkbox"
                  accessibilityState={{ checked: on, disabled }}
                  aria-checked={on}
                  accessibilityLabel={item}
                  disabled={disabled}
                  onPress={() => {
                    tap();
                    store.setMorning({ items: toggleItem(items, item) });
                  }}
                  style={({ pressed }) => [styles.chip, on ? { backgroundColor: accent, borderColor: accent } : null, disabled ? { opacity: 0.4 } : null, pressed ? { opacity: 0.8 } : null]}>
                  {on ? <Icon name="check" size={13} color={c.onTone} /> : null}
                  <Text style={[styles.chipText, on ? { color: c.onTone } : null, ownItem && !isPro ? { textDecorationLine: 'line-through' } : null]}>{item}</Text>
                </Pressable>
              );
            })}
          </View>
          {adding && isPro ? (
            <View style={{ gap: 10 }}>
              <TextInput
                value={own}
                onChangeText={setOwn}
                onSubmitEditing={addOwn}
                placeholder="Feed the cat"
                placeholderTextColor={c.ink3}
                maxLength={MORNING_ITEM_MAX}
                autoFocus
                returnKeyType="done"
                accessibilityLabel="Your own item"
                style={styles.input}
              />
              <BigButton label="Add to my list" disabled={own.trim() === ''} onPress={addOwn} />
            </View>
          ) : (
            <Pressable
              accessibilityRole="button"
              accessibilityLabel={`Add your own${isPro ? '' : ', Pro'}`}
              disabled={full && isPro}
              onPress={() => {
                tap();
                if (!isPro) router.push('/pro');
                else setAdding(true);
              }}
              style={({ pressed }) => [styles.add, full && isPro ? { opacity: 0.4 } : null, pressed ? { opacity: 0.7 } : null]}>
              <Text style={styles.addText}>+ Add your own</Text>
              {isPro ? null : <ProBadge />}
            </Pressable>
          )}
          <Text style={styles.hint}>{full ? `That’s ${MORNING_MOST}, the most. Untick one to swap it.` : 'Up to five things you do before you pick up your phone.'}</Text>
        </Card>
      ) : null}

      <Text style={styles.foot}>
        Calls, texts and your essentials stay open. It starts at the recharge, {clockLabel(settings.rechargeMinute)}, or the first time you use your phone after it. An emergency pass opens everything.
      </Text>
    </Page>
  );
}

const styles = StyleSheet.create({
  master: { minHeight: 66, paddingVertical: 10, flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 12 },
  state: { fontSize: 18, lineHeight: 22, fontWeight: '600', color: c.ink },
  hint: { fontSize: 15, lineHeight: 20, color: c.ink3 },
  count: { fontSize: 14, fontWeight: '600', color: c.ink3 },
  chips: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  chip: { flexDirection: 'row', alignItems: 'center', gap: 6, minHeight: 40, borderRadius: 20, borderWidth: 1.5, borderColor: c.rule, backgroundColor: c.ground, paddingHorizontal: 14 },
  chipText: { fontSize: 15, fontWeight: '600', color: c.ink2 },
  add: { flexDirection: 'row', alignItems: 'center', gap: 8, alignSelf: 'flex-start', minHeight: 40, paddingHorizontal: 2 },
  addText: { fontSize: 16, fontWeight: '600', color: c.ink },
  input: { height: 52, borderRadius: 14, borderWidth: 1.5, borderColor: c.rule, paddingHorizontal: 16, fontSize: 18, color: c.ink, backgroundColor: c.ground },
  foot: { fontSize: 14, lineHeight: 20, color: c.ink3, paddingHorizontal: 2 },
});

import { useRouter } from 'expo-router';
import { useEffect, useState } from 'react';
import { Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { DEFAULT_MORNING, MORNING_SUMS, morningItems } from '@/domain/morning';
import { success, tap } from '@/platform/haptics';
import { usePro } from '@/pro/pro';
import { store } from '@/state/store';
import { Icon } from '@/ui/icons';
import { BigButton } from '@/ui/kit';
import { MORNING_GOLD } from '@/ui/MorningPicture';
import { morningShown } from '@/ui/openMorning';
import { c, display } from '@/ui/theme';
import { useDay } from '@/ui/useDay';
import { SumsWay } from '@/ui/ways/SumsWay';

// The morning check-in itself (src/domain/morning.ts): opened from the morning
// lock screen's notification, or from Today while the morning is waiting. The
// list, one big row to tick for each item, and the button to open the apps at
// the foot, in reach of the thumb; or a few sums. Done, the apps open.

export default function MorningCheckIn() {
  // Asks the store as it draws whether this morning is still waiting.
  'use no memo';
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const isPro = usePro().isPro;
  const { settings, day } = useDay();
  const morning = settings.morning ?? DEFAULT_MORNING;
  const [items] = useState(() => morningItems(morning, isPro));
  const [ticked, setTicked] = useState<readonly string[]>([]);
  const [done, setDone] = useState(false);
  const waiting = store.morningDue();
  const frame = { paddingTop: insets.top + 40, paddingBottom: insets.bottom + 28 };
  const leave = () => (router.canGoBack() ? router.back() : router.replace('/'));
  // While this is up, nothing opens a second one (src/ui/openMorning.ts).
  useEffect(() => morningShown(), []);

  const finish = () => {
    success();
    store.finishMorning();
    setDone(true);
  };

  if (done || !waiting) {
    return (
      <View style={[styles.page, frame]}>
        <View style={{ gap: 12 }}>
          <Icon name="recharge" size={44} color={MORNING_GOLD} />
          <Text accessibilityRole="header" style={styles.title}>
            {done ? 'Have a good day' : day.morningDone ? 'Morning done' : 'Nothing to do'}
          </Text>
          <Text style={styles.lead}>{done ? 'Your apps are open. The battery takes it from here.' : day.morningDone ? 'You’ve done this morning’s check-in. Your apps are open.' : morning.on ? 'Your morning check-in starts at the next recharge.' : 'The morning check-in is off. Turn it on in Settings.'}</Text>
        </View>
        <BigButton label="Done" onPress={leave} />
      </View>
    );
  }

  if (morning.task === 'sums') {
    return (
      <View style={[styles.page, frame]}>
        <View style={{ gap: 26 }}>
          <SumsWay step={{ way: 'sums', count: MORNING_SUMS, minutes: 0 }} title="Good morning" lead={`${MORNING_SUMS} sums, then your apps open for the day.`} practice onDone={finish} />
        </View>
      </View>
    );
  }

  const all = ticked.length === items.length;
  return (
    <View style={[styles.page, { paddingTop: 0, paddingBottom: 0 }]}>
      <ScrollView contentContainerStyle={{ paddingTop: frame.paddingTop, paddingBottom: 24, gap: 26 }}>
        <View style={{ gap: 10 }}>
          <Icon name="recharge" size={44} color={MORNING_GOLD} />
          <Text accessibilityRole="header" style={styles.title}>
            Good morning
          </Text>
          <Text style={styles.lead}>Tick these off, then your apps open for the day.</Text>
        </View>
        <View style={{ gap: 10 }}>
          {items.map((item) => {
            const on = ticked.includes(item);
            return (
              <Pressable
                key={item}
                accessibilityRole="checkbox"
                accessibilityState={{ checked: on }}
                aria-checked={on}
                accessibilityLabel={item}
                onPress={() => {
                  tap();
                  setTicked(on ? ticked.filter((t) => t !== item) : [...ticked, item]);
                }}
                style={({ pressed }) => [styles.item, on ? { borderColor: MORNING_GOLD } : null, pressed ? { opacity: 0.8 } : null]}>
                <View style={[styles.box, on ? { backgroundColor: MORNING_GOLD, borderColor: MORNING_GOLD } : null]}>{on ? <Icon name="check" size={18} color={c.onTone} /> : null}</View>
                <Text style={[styles.itemText, on ? { color: c.ink3, textDecorationLine: 'line-through' } : null]}>{item}</Text>
              </Pressable>
            );
          })}
        </View>
      </ScrollView>
      <View style={{ paddingTop: 12, paddingBottom: frame.paddingBottom, gap: 8 }}>
        <BigButton label={all ? 'Open my apps' : `${items.length - ticked.length} to go`} disabled={!all} tone={all ? MORNING_GOLD : undefined} onPress={finish} />
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  page: { flex: 1, backgroundColor: c.ground, paddingHorizontal: 24, justifyContent: 'space-between' },
  title: { fontFamily: display.bold, fontSize: 40, lineHeight: 42, letterSpacing: -1.2, color: c.ink },
  lead: { fontSize: 16, lineHeight: 22, color: c.ink2 },
  item: { flexDirection: 'row', alignItems: 'center', gap: 14, minHeight: 64, borderRadius: 18, borderWidth: 1.5, borderColor: c.rule, backgroundColor: c.card, paddingHorizontal: 16 },
  box: { width: 30, height: 30, borderRadius: 15, borderWidth: 2, borderColor: c.outline, alignItems: 'center', justifyContent: 'center' },
  itemText: { flex: 1, fontSize: 18, lineHeight: 23, fontWeight: '600', color: c.ink },
});

import { StyleSheet, Text, View, useWindowDimensions } from 'react-native';

import { MORNING_SUMS, type MorningTask } from '@/domain/morning';

import { Icon } from './icons';
import { c, display } from './theme';

// The morning check-in in one picture (Settings > Do more > Morning): a small
// phone showing the morning's screen, with the person's own list (or the
// sums), beside three short lines on how it goes. Drawn like Second thought's
// picture, so the two read as one family.

/** The colour of first light, as on the morning's lock screen (screenTime.ts, `morningShield`). */
export const MORNING_GOLD = '#F2C656';

export function MorningPicture({ task, items }: { task: MorningTask; items: readonly string[] }) {
  const { width } = useWindowDimensions();
  const phoneW = Math.max(108, Math.min(140, Math.round((Math.min(width, 480) - 72) * 0.42)));
  const k = phoneW / 140;
  const rows = items.slice(0, 3);
  return (
    <View
      accessible
      accessibilityRole="image"
      accessibilityLabel={`After the recharge your apps are locked. ${task === 'sums' ? `Solve ${MORNING_SUMS} sums` : 'Tick off your list'} in Plainlimit. Then they open for the day.`}
      style={styles.card}>
      <View style={[styles.phone, { width: phoneW, height: phoneW * 1.62, borderRadius: 24 * k, padding: 5 * k }]}>
        <View style={[styles.screen, { borderRadius: 19 * k, paddingTop: 28 * k, paddingHorizontal: 10 * k, paddingBottom: 10 * k }]}>
          <View style={[styles.island, { top: 7 * k, width: 40 * k, height: 11 * k, borderRadius: 6 * k }]} />
          <Icon name="recharge" size={26 * k} color={MORNING_GOLD} />
          <Text style={[styles.hello, { fontSize: 14 * k, lineHeight: 17 * k, marginTop: 6 * k }]}>Good morning</Text>
          <View style={{ gap: 5 * k, marginTop: 9 * k, alignSelf: 'stretch' }}>
            {task === 'sums' ? (
              <Text style={[styles.sum, { fontSize: 20 * k, lineHeight: 24 * k }]}>47 + 38</Text>
            ) : (
              rows.map((item, i) => (
                <View key={item} style={[styles.row, { gap: 5 * k }]}>
                  <View style={[styles.box, { width: 11 * k, height: 11 * k, borderRadius: 6 * k }, i === 0 ? { backgroundColor: MORNING_GOLD, borderColor: MORNING_GOLD } : null]}>{i === 0 ? <Icon name="check" size={8 * k} color={c.onTone} /> : null}</View>
                  <Text numberOfLines={1} style={[styles.item, { fontSize: 9 * k, lineHeight: 12 * k }]}>
                    {item}
                  </Text>
                </View>
              ))
            )}
          </View>
          <View style={{ flex: 1 }} />
          <View style={[styles.button, { height: 26 * k, borderRadius: 9 * k }]}>
            <Text style={[styles.buttonText, { fontSize: 10 * k }]}>Open my apps</Text>
          </View>
        </View>
      </View>

      <View style={styles.lines}>
        <Line glyph="lock" words="Apps locked after the recharge" />
        <Line glyph={task === 'sums' ? 'sums' : 'check'} words={task === 'sums' ? `Solve ${MORNING_SUMS} sums` : 'Tick off your list'} />
        <Line glyph="recharge" words="Then they open for the day" tint={MORNING_GOLD} />
      </View>
    </View>
  );
}

function Line({ glyph, words, tint = c.ink2 }: { glyph: 'lock' | 'sums' | 'check' | 'recharge'; words: string; tint?: string }) {
  return (
    <View style={styles.line}>
      <View style={styles.dot}>
        <Icon name={glyph} size={15} color={tint} />
      </View>
      <Text style={[styles.lineText, tint !== c.ink2 ? { color: tint } : null]}>{words}</Text>
    </View>
  );
}

const styles = StyleSheet.create({
  card: { flexDirection: 'row', alignItems: 'center', gap: 16, borderRadius: 22, backgroundColor: c.card, padding: 16 },
  phone: { backgroundColor: '#2A2D30' },
  screen: { flex: 1, backgroundColor: '#1B1712', alignItems: 'center', overflow: 'hidden' },
  island: { position: 'absolute', alignSelf: 'center', backgroundColor: '#000' },
  hello: { fontFamily: display.bold, color: c.ink, textAlign: 'center' },
  sum: { fontFamily: display.bold, color: c.ink, textAlign: 'center' },
  row: { flexDirection: 'row', alignItems: 'center' },
  box: { borderWidth: 1.2, borderColor: c.ink3, alignItems: 'center', justifyContent: 'center' },
  item: { flex: 1, color: c.ink2 },
  button: { alignSelf: 'stretch', backgroundColor: MORNING_GOLD, alignItems: 'center', justifyContent: 'center' },
  buttonText: { fontWeight: '700', color: c.onTone },
  lines: { flex: 1, gap: 14 },
  line: { flexDirection: 'row', alignItems: 'center', gap: 10 },
  dot: { width: 30, height: 30, borderRadius: 15, backgroundColor: c.raised, alignItems: 'center', justifyContent: 'center' },
  lineText: { flex: 1, fontSize: 15, lineHeight: 19, fontWeight: '600', color: c.ink2 },
});

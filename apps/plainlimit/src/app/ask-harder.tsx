import { StyleSheet, Switch, Text, View } from 'react-native';

import { OPENS_CHOICES, REST_CHOICES, restWords, type OpensADay, type RestMinutes } from '@/domain/askFirst';
import { clockLabel } from '@/domain/day';
import { askFirstFor } from '@/domain/pro';
import { tap } from '@/platform/haptics';
import { usePro } from '@/pro/pro';
import { store } from '@/state/store';
import { Card, Label, Lead, Page, Pills, Title } from '@/ui/kit';
import { c, display } from '@/ui/theme';
import { useDay } from '@/ui/useDay';

// Settings > Second thought > Make it harder: three optional ways to make the
// Second thought apps harder to open, each off until chosen (1.1's polish,
// 2026-12-01). Growing sums is the owner's idea ("each time you unlock it for
// the day ... adds another sum ... with no cap, until the next day starts",
// "maybe that's not the main option ... like hard mode"). Opens a day and a
// rest after use were pinned for later until then. All three start over at the
// recharge, and an emergency pass goes round them.

export default function AskHarder() {
  const isPro = usePro().isPro;
  const { settings, day, accent } = useDay();
  const ask = askFirstFor(settings, isPro);
  const recharge = clockLabel(settings.rechargeMinute);
  const opens = day.askOpens ?? 0;

  return (
    <Page header top={8}>
      <Title>Make it harder</Title>
      <Lead>For the apps that still pull you back. Each starts over at {recharge}.</Lead>

      <Card style={{ paddingTop: 14, paddingBottom: 16, gap: 12 }}>
        <View style={styles.row}>
          <View style={{ flex: 1, gap: 2 }}>
            <Text style={styles.name}>Growing sums</Text>
            <Text style={styles.hint}>Each open asks for one more sum.</Text>
          </View>
          <Switch
            accessibilityLabel="Growing sums"
            value={ask.growing === true}
            onValueChange={(next) => {
              tap();
              store.setAskFirst({ growing: next });
            }}
            trackColor={{ false: '#39393D', true: accent }}
            thumbColor="#FFFFFF"
            ios_backgroundColor="#39393D"
            style={{ alignSelf: 'center' }}
            {...({ activeThumbColor: '#FFFFFF' } as object)}
          />
        </View>
        {/* The first four opens of a day, each with its sums as small bars: the count says more than a sentence. */}
        <View accessible accessibilityLabel="First open, 1 sum. Second, 2. Third, 3. Fourth, 4. And so on." style={styles.ladder}>
          {[1, 2, 3, 4].map((n) => (
            <View key={n} style={[styles.step, ask.growing ? null : { opacity: 0.45 }]}>
              <View style={styles.bars}>
                {Array.from({ length: n }, (_, i) => (
                  <View key={i} style={[styles.bar, { backgroundColor: ask.growing ? accent : c.ink3 }]} />
                ))}
              </View>
              <Text style={styles.stepFigure}>{n}</Text>
              <Text style={styles.stepName}>{ORDINAL[n - 1]} open</Text>
            </View>
          ))}
        </View>
        {ask.growing ? <Text style={styles.hint}>{opens === 0 ? 'No opens yet today: the next asks for 1 sum.' : `${opens} ${opens === 1 ? 'open' : 'opens'} today: the next asks for ${opens + 1} sums.`}</Text> : null}
      </Card>

      <Card style={{ paddingTop: 14, paddingBottom: 16, gap: 10 }}>
        <Label>Opens a day</Label>
        <Pills
          options={OPENS_CHOICES.map((n) => ({ value: n, label: n === 0 ? 'No limit' : String(n), spoken: n === 0 ? 'No limit' : `${n} opens a day` }))}
          chosen={(ask.opensADay ?? 0) as OpensADay}
          accent={accent}
          onChange={(next) => store.setAskFirst({ opensADay: next === 0 ? undefined : next })}
        />
        <Text style={styles.hint}>{ask.opensADay ? `After ${ask.opensADay} opens, they stay shut until ${recharge}. ${opens} used today.` : 'Open them as often as you solve the sums.'}</Text>
      </Card>

      <Card style={{ paddingTop: 14, paddingBottom: 16, gap: 10 }}>
        <Label>Rest after use</Label>
        <Pills
          options={REST_CHOICES.map((n) => ({ value: n, label: n === 0 ? 'None' : restWords(n), spoken: n === 0 ? 'No rest' : `${restWords(n)} rest` }))}
          chosen={(ask.restMinutes ?? 0) as RestMinutes}
          accent={accent}
          onChange={(next) => store.setAskFirst({ restMinutes: next === 0 ? undefined : next })}
        />
        <Text style={styles.hint}>{ask.restMinutes ? `Once they lock again, they stay shut for ${restWords(ask.restMinutes)}.` : 'They can be opened again as soon as they lock.'}</Text>
      </Card>

      <Text style={styles.foot}>An emergency pass still opens everything.</Text>
    </Page>
  );
}

const ORDINAL = ['1st', '2nd', '3rd', '4th'];

const styles = StyleSheet.create({
  row: { flexDirection: 'row', alignItems: 'center', gap: 12 },
  name: { fontSize: 17, lineHeight: 22, fontWeight: '600', color: c.ink },
  hint: { fontSize: 15, lineHeight: 20, color: c.ink3 },
  ladder: { flexDirection: 'row', gap: 8 },
  step: { flex: 1, borderRadius: 14, borderWidth: 1.5, borderColor: c.rule, backgroundColor: c.ground, paddingTop: 10, paddingBottom: 9, alignItems: 'center', gap: 4 },
  bars: { height: 30, justifyContent: 'flex-end', gap: 3 },
  bar: { width: 22, height: 4.5, borderRadius: 2 },
  stepFigure: { fontFamily: display.bold, fontSize: 22, lineHeight: 26, color: c.ink },
  stepName: { fontSize: 12, lineHeight: 15, color: c.ink3 },
  foot: { fontSize: 14, lineHeight: 20, color: c.ink3, paddingHorizontal: 2 },
});

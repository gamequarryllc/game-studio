import { StyleSheet, Switch, Text, View } from 'react-native';

import { OPENS_CHOICES, REST_CHOICES, chosenHarder, harderOf, restWords, type OpensADay, type RestMinutes } from '@/domain/askFirst';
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
//
// Harder starts at once, easier at the next recharge (the owner, 2026-12-01,
// as for the goal): the choice shows at once, with a line on what stays until
// then. On the day setup finished in, and while a pass runs, all at once.

export default function AskHarder() {
  // Asks the store as it draws whether a change would start at once.
  'use no memo';
  const isPro = usePro().isPro;
  const { settings, accent } = useDay();
  const ask = askFirstFor(settings, isPro);
  const recharge = clockLabel(settings.rechargeMinute);
  const chosen = chosenHarder(ask);
  const now = harderOf(ask);
  const waiting = ask.easier ?? {};
  const free = store.changesFree();

  return (
    <Page header top={8}>
      <Title>Make it harder</Title>
      <Lead>{free ? 'For the apps that still pull you back. Today, any change starts at once.' : `For the apps that still pull you back. Harder starts now; easier waits for ${recharge}.`}</Lead>

      <Card style={{ paddingTop: 14, paddingBottom: 16, gap: 12 }}>
        <View style={styles.row}>
          <View style={{ flex: 1, gap: 2 }}>
            <Text style={styles.name}>Growing sums</Text>
            <Text style={styles.hint}>Each open of an app asks for one more sum.</Text>
          </View>
          <Switch
            accessibilityLabel="Growing sums"
            value={chosen.growing}
            onValueChange={(next) => {
              tap();
              store.setHarder({ growing: next });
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
            <View key={n} style={[styles.step, chosen.growing ? null : { opacity: 0.45 }]}>
              <View style={styles.bars}>
                {Array.from({ length: n }, (_, i) => (
                  <View key={i} style={[styles.bar, { backgroundColor: chosen.growing ? accent : c.ink3 }]} />
                ))}
              </View>
              <Text style={styles.stepFigure}>{n}</Text>
              <Text style={styles.stepName}>{ORDINAL[n - 1]} open</Text>
            </View>
          ))}
        </View>
        {waiting.growing === false ? <Text style={styles.wait}>On until {recharge}, then off.</Text> : null}
        {now.growing ? <Text style={styles.hint}>Each app counts its own opens, starting over at {recharge}.</Text> : null}
      </Card>

      <Card style={{ paddingTop: 14, paddingBottom: 16, gap: 10 }}>
        <Label>Opens a day</Label>
        <Pills
          options={OPENS_CHOICES.map((n) => ({ value: n, label: n === 0 ? 'No limit' : String(n), spoken: n === 0 ? 'No limit' : `${n} opens a day` }))}
          chosen={chosen.opensADay as OpensADay}
          accent={accent}
          onChange={(next) => store.setHarder({ opensADay: next })}
        />
        {waiting.opensADay !== undefined ? <Text style={styles.wait}>{`${now.opensADay} a day until ${recharge}, then ${waiting.opensADay === 0 ? 'no limit' : `${waiting.opensADay} a day`}.`}</Text> : null}
        <Text style={styles.hint}>{now.opensADay ? `After ${now.opensADay} opens in all, your apps stay shut until ${recharge}.` : 'Open them as often as you solve the sums.'}</Text>
      </Card>

      <Card style={{ paddingTop: 14, paddingBottom: 16, gap: 10 }}>
        <Label>Rest after use</Label>
        <Pills
          options={REST_CHOICES.map((n) => ({ value: n, label: n === 0 ? 'None' : restWords(n), spoken: n === 0 ? 'No rest' : `${restWords(n)} rest` }))}
          chosen={chosen.restMinutes as RestMinutes}
          accent={accent}
          onChange={(next) => store.setHarder({ restMinutes: next })}
        />
        {waiting.restMinutes !== undefined ? <Text style={styles.wait}>{`${restWords(now.restMinutes)} rest until ${recharge}, then ${waiting.restMinutes === 0 ? 'none' : restWords(waiting.restMinutes)}.`}</Text> : null}
        <Text style={styles.hint}>{now.restMinutes ? `Once they lock again, they stay shut for ${restWords(now.restMinutes)}.` : 'They can be opened again as soon as they lock.'}</Text>
      </Card>

      <Text style={styles.foot}>An emergency pass opens everything, and lets any change start at once.</Text>
    </Page>
  );
}

const ORDINAL = ['1st', '2nd', '3rd', '4th'];

const styles = StyleSheet.create({
  row: { flexDirection: 'row', alignItems: 'center', gap: 12 },
  name: { fontSize: 17, lineHeight: 22, fontWeight: '600', color: c.ink },
  hint: { fontSize: 15, lineHeight: 20, color: c.ink3 },
  wait: { fontSize: 15, lineHeight: 20, fontWeight: '600', color: c.ink2 },
  ladder: { flexDirection: 'row', gap: 8 },
  step: { flex: 1, borderRadius: 14, borderWidth: 1.5, borderColor: c.rule, backgroundColor: c.ground, paddingTop: 10, paddingBottom: 9, alignItems: 'center', gap: 4 },
  bars: { height: 30, justifyContent: 'flex-end', gap: 3 },
  bar: { width: 22, height: 4.5, borderRadius: 2 },
  stepFigure: { fontFamily: display.bold, fontSize: 22, lineHeight: 26, color: c.ink },
  stepName: { fontSize: 12, lineHeight: 15, color: c.ink3 },
  foot: { fontSize: 14, lineHeight: 20, color: c.ink3, paddingHorizontal: 2 },
});

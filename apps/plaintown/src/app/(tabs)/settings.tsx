import Constants from 'expo-constants';
import { useRouter } from 'expo-router';
import { Platform, ScrollView, Text, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { NAV_LABEL } from '@/domain/directions';
import { emptyDoc, removeFeed, setSettings } from '@/domain/doc';
import { SAMPLE_CENTRE } from '@/domain/sample';
import type { NavApp } from '@/domain/types';
import { openLink } from '@/platform/navigate';
import { events, useEvents } from '@/state/events';
import { store, useDoc } from '@/state/store';
import { choose, confirm } from '@/ui/dialogs';
import { Note, PAD, Row, Section, SwitchRow } from '@/ui/kit';
import { type, useTheme } from '@/ui/theme';

// Where events come from, which map app "Navigate" opens, and the small print.

const SITE = 'https://gamequarryllc.github.io/game-studio';
const SHOW_DEVELOPER = __DEV__ || process.env.EXPO_PUBLIC_PLAYTEST === '1' || Platform.OS === 'web';

function ago(ms: number | undefined): string {
  if (!ms) return '';
  const min = Math.round((Date.now() - ms) / 60_000);
  if (min < 1) return 'just now';
  if (min < 60) return `${min} min ago`;
  const h = Math.round(min / 60);
  return h < 24 ? `${h} h ago` : `${Math.round(h / 24)} d ago`;
}

export default function SettingsScreen() {
  const { c } = useTheme();
  const insets = useSafeAreaInsets();
  const router = useRouter();
  const doc = useDoc();
  const ev = useEvents();
  const s = doc.settings;
  const status = (name: string) => ev.sources.find((x) => x.name === name);

  const change = (patch: Partial<typeof s>) => {
    store.update((d) => setSettings(d, patch));
    events.invalidate();
  };

  const tm = status('Ticketmaster');
  const city = status('Local calendars');

  return (
    <ScrollView style={{ flex: 1, backgroundColor: c.page }} contentContainerStyle={{ paddingTop: insets.top + 12, paddingBottom: 130 }} testID="settings-screen">
      <Text accessibilityRole="header" style={[type.display, { color: c.ink, marginHorizontal: PAD }]}>
        Settings
      </Text>

      <Section title="Where events come from">
        <SwitchRow
          title="Ticketmaster"
          subtitle={
            !s.ticketmasterKey
              ? 'Concerts, comedy, sports and theatre. Needs your own free key.'
              : tm?.state === 'failed'
                ? tm.reason
                : tm?.state === 'ok'
                  ? `${tm.count} ${tm.count === 1 ? 'event' : 'events'} in the last area looked up`
                  : 'Concerts, comedy, sports and theatre.'
          }
          value={s.useTicketmaster && !!s.ticketmasterKey}
          onChange={(v) => (s.ticketmasterKey ? change({ useTicketmaster: v }) : router.push('/ticketmaster'))}
          testID="src-ticketmaster"
        />
        <Row title={s.ticketmasterKey ? 'Change the key' : 'Add a free key'} icon="key" chevron onPress={() => router.push('/ticketmaster')} testID="src-ticketmaster-key" />
        <SwitchRow
          title="Local calendars"
          subtitle={
            city?.state === 'failed'
              ? city.reason
              : city?.state === 'off'
                ? city.reason
                : city?.state === 'ok'
                  ? `${city.count} ${city.count === 1 ? 'event' : 'events'} in the last area looked up`
                  : 'Dance nights, volunteering, library and parks events, gathered each night from public calendars.'
          }
          value={s.useCityFeeds}
          onChange={(v) => change({ useCityFeeds: v })}
          testID="src-city"
          last
        />
      </Section>

      <Section title="Your calendars">
        {doc.feeds.map((f) => (
          <Row
            key={f.id}
            title={f.name}
            subtitle={f.lastError ? f.lastError : f.lastOkAt ? `${f.lastCount ?? 0} ${f.lastCount === 1 ? 'event' : 'events'}, checked ${ago(f.lastOkAt)}` : f.url}
            icon={f.lastError ? 'warning' : 'calendar'}
            testID={`feed-${f.id}`}
            onPress={async () => {
              const what = await choose<'remove'>({ title: f.name, message: f.url, choices: [{ key: 'remove', label: 'Remove this calendar', destructive: true }] });
              if (what === 'remove') {
                store.update((d) => removeFeed(d, f.id));
                events.invalidate();
              }
            }}
          />
        ))}
        <Row title="Add a calendar link" icon="add" chevron onPress={() => router.push('/add-feed')} testID="add-feed" last />
        <Note>A dance club, a volunteer group or a brewery that posts its events: paste the link to its calendar or its events page, and its events join the map. Links stay on this phone.</Note>
      </Section>

      <Section title="Navigate opens">
        <Row
          title="Map app"
          value={s.navApp === 'ask' ? 'Ask each time' : NAV_LABEL[s.navApp]}
          chevron
          testID="nav-app"
          last
          onPress={async () => {
            const picked = await choose<NavApp>({
              title: 'Open directions in',
              choices: [{ key: 'ask', label: 'Ask each time' }, ...(Object.keys(NAV_LABEL) as Exclude<NavApp, 'ask'>[]).map((key) => ({ key, label: NAV_LABEL[key] }))],
            });
            if (picked) store.update((d) => setSettings(d, { navApp: picked }));
          }}
        />
      </Section>

      <Section title="About">
        <Row title="Privacy" icon="hand" chevron onPress={() => void openLink(`${SITE}/apps/privacy/`)} />
        <Row title="Help and support" icon="help" chevron onPress={() => void openLink(`${SITE}/apps/support/`)} last />
        <Note>
          No account and no tracking. To look an area up, the app asks each source for events around the middle of the map; nothing else about you is sent. Map data is Apple&apos;s on iPhone and OpenStreetMap&apos;s on the web.
        </Note>
      </Section>

      {SHOW_DEVELOPER ? (
        <Section title="Developer">
          <SwitchRow
            title="Sample town"
            subtitle="Made-up events at real spots in Tampa, laid over the coming week."
            value={s.sample}
            testID="dev-sample"
            onChange={(v) => {
              change({ sample: v });
              if (v) store.update((d) => ({ ...d, lastCamera: d.lastCamera ?? SAMPLE_CENTRE }));
            }}
          />
          <Row
            title="Start over"
            subtitle="Clears settings, calendars and saved events."
            destructive
            testID="dev-reset"
            last
            onPress={async () => {
              if (await confirm({ title: 'Start over?', message: 'Everything the app keeps is cleared, as on a new install.', confirmLabel: 'Start over', destructive: true })) {
                await store.replace(emptyDoc());
                events.invalidate();
                router.replace('/welcome');
              }
            }}
          />
          <Note>Version {Constants.expoConfig?.version ?? '1.0.0'}</Note>
        </Section>
      ) : null}
      <View style={{ height: 20 }} />
    </ScrollView>
  );
}

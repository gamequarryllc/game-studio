import { useLocalSearchParams, useRouter } from 'expo-router';
import { ScrollView, Text, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { RELEASES, releaseFor } from '@/domain/whatsNew';
import { appVersion } from '@/state/operations';
import { Button } from '@/ui/kit';
import { space, type, useTheme } from '@/ui/theme';
import { WhatsNewArt } from '@/ui/WhatsNewArt';
import { page } from '@/ui/layout';

/** What changed in this version: a short list, each change with a small picture of it. */
export default function WhatsNewScreen() {
  const { c } = useTheme();
  const insets = useSafeAreaInsets();
  const router = useRouter();
  const { version } = useLocalSearchParams<{ version?: string }>();
  const release = RELEASES.find((r) => r.version === version) ?? releaseFor(appVersion());
  const close = () => (router.canGoBack() ? router.back() : router.replace('/'));

  return (
    <View testID="whats-new" style={{ flex: 1, backgroundColor: c.paper }}>
      <ScrollView contentContainerStyle={[page, { paddingHorizontal: space.xxl, paddingTop: space.huge, paddingBottom: space.xl }]}>
        <Text accessibilityRole="header" style={[type.largeTitle, { color: c.ink }]}>
          What’s new
        </Text>
        {release ? <Text style={[type.subhead, { color: c.ink2, marginTop: space.xs }]}>{`Plainproof ${release.version}`}</Text> : null}

        <View style={{ marginTop: space.xxl, gap: space.xl }}>
          {(release?.notes ?? []).map((note) => (
            <View key={note.title} testID={`whats-new-${note.art}`} style={{ flexDirection: 'row', alignItems: 'center', gap: space.l }}>
              <WhatsNewArt art={note.art} />
              <View style={{ flex: 1 }}>
                <Text style={[type.headline, { color: c.ink }]}>{note.title}</Text>
                <Text style={[type.subhead, { color: c.ink2, marginTop: 2 }]}>{note.body}</Text>
              </View>
            </View>
          ))}
        </View>
      </ScrollView>
      <View style={[page, { paddingHorizontal: space.xxl, paddingTop: space.m, paddingBottom: insets.bottom + space.l }]}>
        <Button testID="whats-new-done" label="Continue" onPress={close} />
      </View>
    </View>
  );
}

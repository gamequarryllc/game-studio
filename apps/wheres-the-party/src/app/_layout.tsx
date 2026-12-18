import { useFonts } from 'expo-font';
import { DarkTheme, DefaultTheme, Stack, ThemeProvider, useRouter } from 'expo-router';
import * as SplashScreen from 'expo-splash-screen';
import { StatusBar } from 'expo-status-bar';
import { useEffect } from 'react';
import { Platform, View } from 'react-native';

import { destination } from '@/domain/dataset';
import { planReminders } from '@/domain/reminders';
import { addDays } from '@/domain/weeks';
import { applyPlan, onReminderOpened } from '@/platform/notify';
import { store, useDoc, useStore } from '@/state/store';
import { DialogHost } from '@/ui/dialogs';
import { DISPLAY, useTheme } from '@/ui/theme';

SplashScreen.preventAutoHideAsync().catch(() => {});

// Only the two weights the app uses are bundled (Bricolage Grotesque, SIL Open Font License).
const FONTS = {
  BricolageGrotesque_700Bold: require('@expo-google-fonts/bricolage-grotesque/700Bold/BricolageGrotesque_700Bold.ttf'),
  BricolageGrotesque_800ExtraBold: require('@expo-google-fonts/bricolage-grotesque/800ExtraBold/BricolageGrotesque_800ExtraBold.ttf'),
};

/**
 * The studio site can only serve the preview's front page. When someone
 * reloads a deeper page, the site sends them back here with the page they
 * wanted in "?p=", and this puts them on it.
 */
function useWebDeepLink(ready: boolean) {
  const router = useRouter();
  useEffect(() => {
    if (!ready || Platform.OS !== 'web') return;
    const wanted = new URLSearchParams(window.location.search).get('p');
    if (wanted && wanted.startsWith('/') && !wanted.startsWith('//')) router.replace(wanted as never);
  }, [ready, router]);
}

/** Keeps the phone's waiting reminders in step with your marked trips, and opens a trip when one is tapped. */
function useTripReminders(ready: boolean) {
  const router = useRouter();
  const doc = useDoc();
  useEffect(() => {
    if (ready) void applyPlan(planReminders(doc, new Date(), destination));
  }, [ready, doc]);
  useEffect(() => {
    if (!ready) return;
    return onReminderOpened(({ destinationId, week }) => {
      router.push({ pathname: '/place/[id]', params: { id: destinationId, start: week, end: addDays(week, 6) } });
    });
  }, [ready, router]);
}

export default function RootLayout() {
  const { c, dark } = useTheme();
  const [fontsLoaded, fontError] = useFonts(FONTS);
  const loaded = useStore().state === 'ready';

  useEffect(() => {
    void store.start();
  }, []);

  const ready = (fontsLoaded || fontError !== null) && loaded;
  useEffect(() => {
    if (ready) SplashScreen.hideAsync().catch(() => {});
  }, [ready]);
  useWebDeepLink(ready);
  useTripReminders(ready);

  if (!ready) return <View style={{ flex: 1, backgroundColor: c.page }} />;

  const base = dark ? DarkTheme : DefaultTheme;
  const navTheme = { ...base, colors: { ...base.colors, primary: c.ink, background: c.page, card: c.page, text: c.ink, border: c.rule, notification: c.packed } };

  return (
    <ThemeProvider value={navTheme}>
      <StatusBar style={dark ? 'light' : 'dark'} />
      <View style={{ flex: 1, backgroundColor: Platform.OS === 'web' ? (dark ? '#050812' : '#DCD4C3') : c.page }}>
        <View style={{ flex: 1, width: '100%', maxWidth: Platform.OS === 'web' ? 480 : undefined, alignSelf: 'center', backgroundColor: c.page, overflow: 'hidden' }}>
          <Stack
            screenOptions={{
              headerTintColor: c.ink,
              headerStyle: { backgroundColor: c.page },
              headerShadowVisible: false,
              headerTitleStyle: { color: c.ink, fontFamily: DISPLAY, fontSize: 19 } as never,
              headerBackButtonDisplayMode: 'default',
              contentStyle: { backgroundColor: c.page },
            }}>
            <Stack.Screen name="index" options={{ headerShown: false, title: 'Explore' }} />
            <Stack.Screen name="when" options={{ presentation: 'modal', title: 'When are you free?' }} />
            <Stack.Screen name="saved" options={{ title: 'Saved', headerLargeTitle: true }} />
            <Stack.Screen name="about" options={{ title: 'Settings', headerLargeTitle: true }} />
            <Stack.Screen name="welcome" options={{ headerShown: false, animation: 'fade', title: 'Welcome' }} />
            <Stack.Screen name="place/[id]" options={{ headerShown: false, title: '' }} />
            <Stack.Screen name="+not-found" options={{ title: '' }} />
          </Stack>
          <DialogHost />
        </View>
      </View>
    </ThemeProvider>
  );
}

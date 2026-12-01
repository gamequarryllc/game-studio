import { SpaceGrotesk_600SemiBold } from '@expo-google-fonts/space-grotesk/600SemiBold';
import { SpaceGrotesk_700Bold } from '@expo-google-fonts/space-grotesk/700Bold';
import { useFonts } from 'expo-font';
import { DarkTheme, Stack, ThemeProvider, usePathname, useRouter } from 'expo-router';
import * as SplashScreen from 'expo-splash-screen';
import { StatusBar } from 'expo-status-bar';
import { useEffect } from 'react';
import { Platform, View } from 'react-native';

import { onNoticeRoute } from '@/platform/notices';
import { pro } from '@/pro/pro';
import { store, useStoreValue } from '@/state/store';
import { openMorning } from '@/ui/openMorning';
import { screenInFront } from '@/ui/freshStart';
import { c } from '@/ui/theme';

SplashScreen.preventAutoHideAsync().catch(() => {});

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

const navTheme = {
  ...DarkTheme,
  colors: { ...DarkTheme.colors, primary: c.ink, background: c.ground, card: c.ground, text: c.ink, border: c.rule, notification: c.ink },
};

export default function RootLayout() {
  const [fontsLoaded, fontError] = useFonts({ SpaceGrotesk_600SemiBold, SpaceGrotesk_700Bold });
  const loaded = useStoreValue((s) => s.state === 'ready');

  useEffect(() => {
    void store.start();
    // The store hears about Pro from here: bought, restored, refunded, or read at start.
    const tell = () => store.setPro(pro.snapshot().isPro, pro.snapshot().ready);
    const stop = pro.subscribe(tell);
    void pro.start().then(tell);
    return stop;
  }, []);

  const ready = (fontsLoaded || fontError !== null) && loaded;
  useEffect(() => {
    if (ready) SplashScreen.hideAsync().catch(() => {});
  }, [ready]);
  useWebDeepLink(ready);
  const router = useRouter();
  useEffect(() => {
    if (!ready) return;
    // The morning check-in may be opening already, from Today (src/ui/openMorning.ts).
    return onNoticeRoute((route) => (route === '/morning' ? openMorning((r) => router.push(r)) : router.push(route)));
  }, [ready, router]);
  // A first launch goes through setup before anything else.
  const setupDone = useStoreValue((s) => s.doc.setupDone);
  const pathname = usePathname();
  useEffect(() => {
    if (ready && !setupDone && pathname !== '/setup') router.replace('/setup');
  }, [ready, setupDone, pathname, router]);
  // Today draws the phone's pictures afresh once a screen with a keyboard has gone (freshStart.ts).
  useEffect(() => screenInFront(pathname), [pathname]);

  if (!ready) return <View style={{ flex: 1, backgroundColor: c.ground }} />;

  return (
    <ThemeProvider value={navTheme}>
      <StatusBar style="light" />
      {/* On a wide browser window the preview keeps the proportions of a phone. */}
      <View style={{ flex: 1, backgroundColor: Platform.OS === 'web' ? '#050606' : c.ground }}>
        <View style={{ flex: 1, width: '100%', maxWidth: Platform.OS === 'web' ? 480 : undefined, alignSelf: 'center', backgroundColor: c.ground, overflow: 'hidden' }}>
          <Stack
            screenOptions={{
              headerTintColor: c.ink,
              headerStyle: { backgroundColor: c.ground },
              headerShadowVisible: false,
              headerTitleStyle: { color: c.ink, fontWeight: '600' },
              headerBackButtonDisplayMode: 'minimal',
              contentStyle: { backgroundColor: c.ground },
            }}>
            <Stack.Screen name="(tabs)" options={{ headerShown: false, title: 'Today' }} />
            <Stack.Screen name="setup" options={{ headerShown: false, gestureEnabled: false, animation: 'fade', title: 'Set up Plainlimit' }} />
            <Stack.Screen name="what-counts" options={{ title: '' }} />
            <Stack.Screen name="tips" options={{ title: '' }} />
            <Stack.Screen name="ask-first" options={{ title: '' }} />
            <Stack.Screen name="ask-harder" options={{ title: '' }} />
            <Stack.Screen name="morning-setup" options={{ title: '' }} />
            <Stack.Screen name="photos" options={{ title: '' }} />
            <Stack.Screen name="record" options={{ title: '' }} />
            <Stack.Screen name="pro" options={{ headerShown: false, title: 'Plainlimit Pro' }} />
            <Stack.Screen name="sums" options={{ title: '' }} />
            <Stack.Screen name="recharge" options={{ title: '' }} />
            <Stack.Screen name="lock-message" options={{ title: '' }} />
            <Stack.Screen name="widget" options={{ title: '' }} />
            <Stack.Screen name="pass" options={{ presentation: 'formSheet', sheetAllowedDetents: [0.66, 1], sheetGrabberVisible: true, sheetCornerRadius: 28, headerShown: false, title: 'Emergency pass' }} />
            <Stack.Screen name="ask" options={{ presentation: 'modal', headerShown: false, title: 'Second thought' }} />
            <Stack.Screen name="puzzle" options={{ presentation: 'modal', headerShown: false, title: 'Earn more time' }} />
            <Stack.Screen name="morning" options={{ presentation: 'fullScreenModal', headerShown: false, gestureEnabled: false, animation: 'fade', title: 'Good morning' }} />
            <Stack.Screen name="screens/warning" options={{ presentation: 'fullScreenModal', headerShown: false, animation: 'fade', title: 'Warning screen' }} />
            <Stack.Screen name="screens/empty" options={{ presentation: 'fullScreenModal', headerShown: false, animation: 'fade', title: 'Empty screen' }} />
            <Stack.Screen name="+not-found" options={{ title: '' }} />
          </Stack>
        </View>
      </View>
    </ThemeProvider>
  );
}

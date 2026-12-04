import { useFonts } from 'expo-font';
import { DarkTheme, DefaultTheme, Stack, ThemeProvider, useRouter } from 'expo-router';
import * as SplashScreen from 'expo-splash-screen';
import { StatusBar } from 'expo-status-bar';
import { useEffect } from 'react';
import { Platform, View } from 'react-native';

import { pruneSaved } from '@/domain/doc';
import { store, useStore } from '@/state/store';
import { DialogHost } from '@/ui/dialogs';
import { DISPLAY, useTheme } from '@/ui/theme';

SplashScreen.preventAutoHideAsync().catch(() => {});

// Only the two weights the app uses are bundled (Big Shoulders, SIL Open Font License).
const FONTS = {
  BigShouldersDisplay_700Bold: require('@expo-google-fonts/big-shoulders-display/BigShouldersDisplay_700Bold.ttf'),
  BigShouldersDisplay_800ExtraBold: require('@expo-google-fonts/big-shoulders-display/BigShouldersDisplay_800ExtraBold.ttf'),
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

export default function RootLayout() {
  const { c, dark } = useTheme();
  const [fontsLoaded, fontError] = useFonts(FONTS);
  const loaded = useStore().state === 'ready';

  useEffect(() => {
    void store.start().then(() => store.update((d, now) => pruneSaved(d, now)));
  }, []);

  const ready = (fontsLoaded || fontError !== null) && loaded;
  useEffect(() => {
    if (ready) SplashScreen.hideAsync().catch(() => {});
  }, [ready]);
  useWebDeepLink(ready);

  if (!ready) return <View style={{ flex: 1, backgroundColor: c.page }} />;

  const base = dark ? DarkTheme : DefaultTheme;
  const navTheme = {
    ...base,
    colors: { ...base.colors, primary: c.ink, background: c.page, card: c.page, text: c.ink, border: c.rule, notification: c.marquee },
  };

  return (
    <ThemeProvider value={navTheme}>
      <StatusBar style={dark ? 'light' : 'dark'} />
      {/* On a wide browser window the preview keeps the proportions of a phone. */}
      <View style={{ flex: 1, backgroundColor: Platform.OS === 'web' ? (dark ? '#050608' : '#D9D6CE') : c.page }}>
        <View style={{ flex: 1, width: '100%', maxWidth: Platform.OS === 'web' ? 480 : undefined, alignSelf: 'center', backgroundColor: c.page, overflow: 'hidden' }}>
          <Stack
            screenOptions={{
              headerTintColor: c.ink,
              headerStyle: { backgroundColor: c.page },
              headerShadowVisible: false,
              headerTitleStyle: { color: c.ink, fontFamily: DISPLAY, fontSize: 22 } as never,
              headerTitleAlign: 'center',
              headerBackButtonDisplayMode: 'minimal',
              contentStyle: { backgroundColor: c.page },
            }}>
            <Stack.Screen name="(tabs)" options={{ headerShown: false, title: 'Map' }} />
            <Stack.Screen name="welcome" options={{ headerShown: false, animation: 'fade', title: 'Welcome' }} />
            <Stack.Screen name="event/[id]" options={{ title: '', headerTransparent: false }} />
            <Stack.Screen name="find" options={{ presentation: 'modal', title: 'Find a city' }} />
            <Stack.Screen name="add-feed" options={{ presentation: 'modal', title: 'Add a calendar' }} />
            <Stack.Screen name="ticketmaster" options={{ presentation: 'modal', title: 'Ticketmaster key' }} />
            <Stack.Screen name="+not-found" options={{ title: '' }} />
          </Stack>
          <DialogHost />
        </View>
      </View>
    </ThemeProvider>
  );
}

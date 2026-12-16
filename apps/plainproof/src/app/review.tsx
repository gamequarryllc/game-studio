import { useLocalSearchParams, useRouter } from 'expo-router';
import { useEffect } from 'react';
import { View } from 'react-native';

import { sortItems } from '@/domain/selectors';
import { DEV_TOOLS, pro } from '@/pro/pro';
import { loadSample } from '@/state/operations';
import { store } from '@/state/store';
import { useTheme } from '@/ui/theme';

/**
 * For the build's picture review only (the "ui-review" mode of the iOS app build): a link such as
 * plainproof://review?sample=1&pro=1&to=item opens one screen with the sample home in it, so the Simulator can be
 * photographed on every screen without a finger. It does anything only in a build with the developer tools in
 * (playtest, never the App Store build); anywhere else it goes to the Rooms tab.
 */
export default function Review() {
  const { c } = useTheme();
  const router = useRouter();
  const { sample, pro: wantPro, to } = useLocalSearchParams<{ sample?: string; pro?: string; to?: string }>();

  useEffect(() => {
    let gone = false;
    void (async () => {
      if (DEV_TOOLS) {
        if (sample === '1') await loadSample('home');
        if (wantPro === '1') pro.setPretend(true);
        if (wantPro === '0') pro.setPretendFree(true);
      }
      if (gone) return;
      const doc = store.get();
      const items = sortItems(doc.items, 'value');
      const room = doc.rooms.find((r) => doc.items.some((i) => i.roomId === r.id)) ?? doc.rooms[0];
      router.replace('/');
      if (!DEV_TOOLS) return;
      // Pushed over the Rooms tab, so "back" works in the picture as it would for a person.
      const go = () => {
        switch (to) {
          case 'room':
            if (room) router.push({ pathname: '/room/[id]', params: { id: room.id } });
            break;
          case 'item':
            if (items[0]) router.push({ pathname: '/item/[id]', params: { id: items[0].id } });
            break;
          case 'items':
            router.push('/items');
            break;
          case 'item-form':
            router.push('/item-form');
            break;
          case 'places':
            router.push('/places');
            break;
          case 'pro':
            router.push('/pro');
            break;
          case 'whats-new':
            router.push({ pathname: '/whats-new', params: { auto: '1' } });
            break;
          case 'report':
            router.navigate('/report');
            break;
          case 'settings':
            router.navigate('/settings');
            break;
          default:
            break;
        }
      };
      setTimeout(go, 300);
    })();
    return () => {
      gone = true;
    };
  }, [sample, wantPro, to, router]);

  return <View style={{ flex: 1, backgroundColor: c.paper }} />;
}

import { Linking, Platform } from 'react-native';

import { NAV_LABEL, navLinks, type Destination } from '@/domain/directions';
import type { NavApp } from '@/domain/types';
import { choose } from '@/ui/dialogs';

// "Navigate": opens directions in the person's map app. With no app chosen in
// Settings, it asks each time. Google Maps and Waze open in the browser when
// the app is not installed.

async function open(links: { app: string; web: string }): Promise<void> {
  if (Platform.OS === 'web') {
    window.open(links.web, '_blank', 'noopener');
    return;
  }
  try {
    if (links.app !== links.web && (await Linking.canOpenURL(links.app))) {
      await Linking.openURL(links.app);
      return;
    }
  } catch {
    // fall through to the web link
  }
  await Linking.openURL(links.web).catch(() => {});
}

export async function navigate(to: Destination, preferred: NavApp): Promise<void> {
  let app = preferred;
  if (app === 'ask') {
    const picked = await choose<Exclude<NavApp, 'ask'>>({
      title: `Directions to ${to.name || 'this event'}`,
      choices: (Object.keys(NAV_LABEL) as Exclude<NavApp, 'ask'>[]).map((key) => ({ key, label: NAV_LABEL[key] })),
    });
    if (!picked) return;
    app = picked;
  }
  await open(navLinks(to, app as Exclude<NavApp, 'ask'>));
}

export async function openLink(url: string): Promise<void> {
  if (Platform.OS === 'web') {
    window.open(url, '_blank', 'noopener');
    return;
  }
  await Linking.openURL(url).catch(() => {});
}

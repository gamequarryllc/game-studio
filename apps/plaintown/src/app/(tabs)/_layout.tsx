import { Redirect } from 'expo-router';

import { useDoc } from '@/state/store';
import AppTabs from '@/ui/AppTabs';

export default function TabsLayout() {
  const doc = useDoc();
  // The first time, the welcome screen explains the map and asks where to start.
  if (!doc.settings.onboarded) return <Redirect href="/welcome" />;
  return <AppTabs />;
}

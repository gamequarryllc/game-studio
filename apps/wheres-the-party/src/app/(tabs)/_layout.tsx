import { Redirect } from 'expo-router';

import { useDoc } from '@/state/store';
import AppTabs from '@/ui/AppTabs';

export default function TabsLayout() {
  const doc = useDoc();
  // The first time, the welcome screen says what this is and asks for 18+.
  if (!doc.adult) return <Redirect href="/welcome" />;
  return <AppTabs />;
}

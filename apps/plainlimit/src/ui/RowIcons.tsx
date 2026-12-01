import { View } from 'react-native';

import { AppIcons } from './AppIcons';

// The first few of the person's own app icons, small, at the end of a row:
// Settings' Essentials row, and Second thought's "Your apps" (the owner on
// build 191: "would be kind of cool if it showed the icons for them too").

/** How big the icons are. */
export const ROW_ICON = 30;
/** The room across between them: the least the icon grid keeps (ui/iconGrid.ts), which makes them `ROW_ICON` big. */
const ROW_ACROSS = 10;
/** How many the row has room for. */
const ROW_MOST = 3;

/**
 * Drawn by the phone (ui/AppIcons.tsx). With more than fit, the grid is asked
 * for one square more than the row holds: its "+N" square then falls on a
 * second row, which is cut off, and the row shows three real icons beside its
 * count. `label` is read out only where the row isn't one button already.
 * `categories`: a whole category ticked is drawn as one icon, for a list
 * counted that way (Second thought's).
 */
export function RowIcons({ count, picks, label, categories = false }: { count: number; picks: string | null; label: string; categories?: boolean }) {
  const shown = Math.min(ROW_MOST, count);
  if (shown === 0) return null;
  return (
    <View style={{ width: shown * ROW_ICON + (shown - 1) * ROW_ACROSS, height: ROW_ICON, overflow: 'hidden' }}>
      <AppIcons selection={picks} categories={categories} count={count} columns={shown} limit={count > ROW_MOST ? ROW_MOST + 1 : 0} label={label} />
    </View>
  );
}

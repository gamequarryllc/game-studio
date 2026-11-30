import type { WayId } from '@/domain/ways';

import type { IconName } from './icons';

/** The picture of each way to unlock, where a way is chosen and on its tile in Settings. TypeScript refuses a way with none. */
export const WAY_ICON: Readonly<Record<WayId, IconName>> = {
  sums: 'sums',
  pushUps: 'pushUps',
  typing: 'typing',
  pause: 'pause',
  tag: 'tag',
};

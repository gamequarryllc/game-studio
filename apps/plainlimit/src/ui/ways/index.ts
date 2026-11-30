import type { ComponentType } from 'react';

import type { WayId } from '@/domain/ways';

import { PushUpsWay } from './PushUpsWay';
import { SumsWay } from './SumsWay';
import type { WayScreenProps } from './types';

// The screen of each way to unlock (src/domain/ways.ts). A new way is listed
// here once; TypeScript refuses a way with no screen.

export const WAY_SCREENS: Readonly<Record<WayId, ComponentType<WayScreenProps>>> = {
  sums: SumsWay,
  pushUps: PushUpsWay,
};

export type { WayScreenProps } from './types';

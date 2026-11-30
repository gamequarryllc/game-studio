import type { ComponentType } from 'react';

import type { WayId } from '@/domain/ways';

import { PauseWay } from './PauseWay';
import { PushUpsWay } from './PushUpsWay';
import { SumsWay } from './SumsWay';
import { TagWay } from './TagWay';
import { TypingWay } from './TypingWay';
import type { WayScreenProps } from './types';

// The screen of each way to unlock (src/domain/ways.ts). A new way is listed
// here once; TypeScript refuses a way with no screen.

export const WAY_SCREENS: Readonly<Record<WayId, ComponentType<WayScreenProps>>> = {
  sums: SumsWay,
  pushUps: PushUpsWay,
  typing: TypingWay,
  pause: PauseWay,
  tag: TagWay,
};

export type { WayScreenProps } from './types';

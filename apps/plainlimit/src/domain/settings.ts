// The handful of choices a person makes, their limits, and how a saved copy
// is read back without trusting it.

import { DEFAULT_ASK_FIRST, repairAskFirst } from './askFirst';
import { wrapMinute } from './day';
import { repairMorning } from './morning';
import { repairPhotos } from './photos';
import { SUM_LEVELS, type SumLevel } from './puzzle';
import { cleanTagId } from './tag';
import type { CountMode, EmptyLevel, Settings } from './types';
import { DEFAULT_LENGTHS, DEFAULT_WAY, lengthsOf, wayOf } from './ways';

export const GOAL_MIN = 30;
export const GOAL_MAX = 12 * 60;
export const GOAL_STEP = 15;
export const RECHARGE_STEP = 30;
export const ALLOWED_MAX = 12;
/** The longest lock screen message: one or two lines on Apple's lock screen. */
export const LOCK_MESSAGE_MAX = 80;

/**
 * Ready-made lock screen messages, free for everyone. Words of one's own are
 * Pro (the owner, 2026-11-21: show the ready-made ones first, then let Pro
 * change them).
 */
export const LOCK_MESSAGE_IDEAS: readonly string[] = ['What were you about to do instead?', 'You set this limit for a reason.', 'Text someone you miss.', 'Go outside. The feed will still be there tomorrow.'];

export function isLockMessageIdea(text: string): boolean {
  return LOCK_MESSAGE_IDEAS.includes(text);
}

/** Tidies a lock screen message: one line, no outer spaces, at most LOCK_MESSAGE_MAX characters. */
export function cleanLockMessage(text: string): string {
  return text.replace(/\s+/g, ' ').trim().slice(0, LOCK_MESSAGE_MAX).trim();
}

export const DEFAULT_SETTINGS: Settings = {
  goalMinutes: 180,
  rechargeMinute: 6 * 60,
  countMode: 'everything',
  emptyLevel: 'work',
  allowed: ['Phone', 'Messages', 'Maps'],
  askFirst: DEFAULT_ASK_FIRST,
  sumLevel: 'normal',
};

export function clampGoal(minutes: number): number {
  const stepped = Math.round(minutes / GOAL_STEP) * GOAL_STEP;
  return Math.min(GOAL_MAX, Math.max(GOAL_MIN, stepped));
}

/** One step up or down from a goal, staying inside the limits. */
export function stepGoal(goalMinutes: number, direction: 1 | -1): number {
  return clampGoal(goalMinutes + direction * GOAL_STEP);
}

/** One step later or earlier for the recharge time, wrapping past midnight. */
export function stepRecharge(rechargeMinute: number, direction: 1 | -1): number {
  return wrapMinute(rechargeMinute + direction * RECHARGE_STEP);
}

const COUNT_MODES: readonly CountMode[] = ['everything', 'timeWasters', 'custom'];
const EMPTY_LEVELS: readonly EmptyLevel[] = ['warn', 'work', 'locked'];

/** Tidies a name typed for the always-allowed list; empty when there is nothing usable. */
export function cleanAppName(name: string): string {
  return name.replace(/\s+/g, ' ').trim().slice(0, 40);
}

/** Adds a name to the always-allowed list, once, up to the limit. */
export function withAllowed(allowed: readonly string[], name: string): string[] {
  const clean = cleanAppName(name);
  if (!clean) return [...allowed];
  if (allowed.some((a) => a.toLowerCase() === clean.toLowerCase())) return [...allowed];
  if (allowed.length >= ALLOWED_MAX) return [...allowed];
  return [...allowed, clean];
}

export function withoutAllowed(allowed: readonly string[], name: string): string[] {
  return allowed.filter((a) => a !== name);
}

/** Reads settings from anything at all, keeping what is valid and defaulting the rest. */
export function repairSettings(raw: unknown): Settings {
  const r = (raw && typeof raw === 'object' ? raw : {}) as Record<string, unknown>;
  const goal = typeof r.goalMinutes === 'number' && Number.isFinite(r.goalMinutes) ? clampGoal(r.goalMinutes) : DEFAULT_SETTINGS.goalMinutes;
  const recharge = typeof r.rechargeMinute === 'number' && Number.isFinite(r.rechargeMinute) ? wrapMinute(Math.round(r.rechargeMinute / RECHARGE_STEP) * RECHARGE_STEP) : DEFAULT_SETTINGS.rechargeMinute;
  const nextRecharge = typeof r.nextRechargeMinute === 'number' && Number.isFinite(r.nextRechargeMinute) ? wrapMinute(Math.round(r.nextRechargeMinute / RECHARGE_STEP) * RECHARGE_STEP) : recharge;
  const countMode = COUNT_MODES.includes(r.countMode as CountMode) ? (r.countMode as CountMode) : DEFAULT_SETTINGS.countMode;
  const emptyLevel = EMPTY_LEVELS.includes(r.emptyLevel as EmptyLevel) ? (r.emptyLevel as EmptyLevel) : DEFAULT_SETTINGS.emptyLevel;
  let allowed = DEFAULT_SETTINGS.allowed;
  if (Array.isArray(r.allowed)) {
    allowed = [];
    for (const item of r.allowed) {
      if (typeof item === 'string') allowed = withAllowed(allowed, item);
    }
  }
  const sumLevel = SUM_LEVELS.includes(r.sumLevel as SumLevel) ? (r.sumLevel as SumLevel) : 'normal';
  const lockMessage = typeof r.lockMessage === 'string' ? cleanLockMessage(r.lockMessage) : '';
  // The default way and lengths are not written down; only a change from them is.
  // (Build 162, a test build, saved push-ups as `earnWith`.)
  // A tag with no paired tag to scan reads as sums (`wayOf`).
  const tagId = cleanTagId(r.tagId);
  const unlockWay = wayOf({ unlockWay: (r.unlockWay ?? r.earnWith) as Settings['unlockWay'], ...(tagId ? { tagId } : {}) }).id;
  const unlockLengths = lengthsOf({ unlockLengths: r.unlockLengths as Settings['unlockLengths'] });
  const morning = repairMorning(r.morning);
  const photos = repairPhotos(r.photos);
  return {
    goalMinutes: goal,
    rechargeMinute: recharge,
    ...(nextRecharge !== recharge ? { nextRechargeMinute: nextRecharge } : {}),
    countMode,
    emptyLevel,
    allowed,
    askFirst: repairAskFirst(r.askFirst),
    sumLevel,
    ...(lockMessage ? { lockMessage } : {}),
    ...(unlockWay !== DEFAULT_WAY ? { unlockWay } : {}),
    ...(unlockLengths !== DEFAULT_LENGTHS ? { unlockLengths } : {}),
    ...(tagId ? { tagId } : {}),
    ...(morning ? { morning } : {}),
    ...(photos.length > 0 ? { photos } : {}),
  };
}

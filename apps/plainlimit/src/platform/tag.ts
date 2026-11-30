import { requireOptionalNativeModule } from 'expo';
import { Platform } from 'react-native';

import { cleanTagId } from '@/domain/tag';

import { MOCK } from './mock';

// Reading an NFC tag, for the tag as a way to unlock (src/domain/tag.ts). The
// iPhone's side is modules/plainlimit-widgets/ios/PlainlimitTagModule.swift:
// it puts up iOS's own "Ready to Scan" sheet and hands back the serial number
// of the tag held against the phone. Nothing is written to the tag.

/** What a scan came to: a tag's serial number, or why there is none. */
export type TagScan = { id: string } | { problem: 'cancelled' | 'failed' | 'unavailable' };

interface NativeTag {
  available(): boolean;
  scan(message: string): Promise<{ id?: string; problem?: string }>;
}

const native = Platform.OS === 'ios' ? requireOptionalNativeModule<NativeTag>('PlainlimitTag') : null;

function nativeAvailable(): boolean {
  try {
    return native?.available() === true;
  } catch {
    return false;
  }
}

/**
 * Tags can be read here: an iPhone, in a build that carries the module. An
 * iPad has no reader. The web preview pretends, so the screens can be walked
 * through; "?mock=noNfc" shows a phone that can't.
 */
export const TAG_AVAILABLE = Platform.OS === 'web' ? !MOCK.has('noNfc') : nativeAvailable();

/**
 * The web preview's pretend tag. "?mock=tagOther" holds up another tag than
 * the first, "?mock=tagRandom" one that reads differently every time (a bank
 * card), "?mock=tagCancel" closes the sheet without one.
 */
const PRETEND_TAG = '04A1B2C3D4E5F6';
let pretendScans = 0;
async function pretendScan(): Promise<TagScan> {
  await new Promise((resolve) => setTimeout(resolve, 400));
  if (MOCK.has('tagCancel')) return { problem: 'cancelled' };
  pretendScans += 1;
  if (MOCK.has('tagRandom')) return { id: `08${String(1000000 + pretendScans * 7919).slice(-6)}` };
  return { id: MOCK.has('tagOther') ? '04FFEEDDCCBBAA' : PRETEND_TAG };
}

/**
 * Asks for a tag to be held against the phone, with `message` on iOS's sheet.
 * One scan at a time: the sheet is the phone's own, and it is already up.
 */
export async function scanTag(message: string): Promise<TagScan> {
  if (!native) return Platform.OS === 'web' && TAG_AVAILABLE ? pretendScan() : { problem: 'unavailable' };
  try {
    const result = await native.scan(message);
    const id = cleanTagId(result?.id);
    if (id) return { id };
    if (result?.problem === 'cancelled' || result?.problem === 'unavailable') return { problem: result.problem };
    return { problem: 'failed' };
  } catch {
    return { problem: 'failed' };
  }
}

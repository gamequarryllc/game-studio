import { Dimensions, Platform } from 'react-native';

// What the app calls the device it runs on, in its own words ("Stays on this iPad."). The web preview speaks as the iPhone app.

export type DeviceWord = 'iPhone' | 'iPad' | 'phone' | 'tablet';

export function deviceWordFor(os: string, isPad: boolean, isTablet = false): DeviceWord {
  if (os === 'ios') return isPad ? 'iPad' : 'iPhone';
  if (os === 'android') return isTablet ? 'tablet' : 'phone';
  return isPad ? 'iPad' : 'iPhone';
}

/** "iPhone", "iPad", "phone" or "tablet". */
const screen = Dimensions.get('screen');
/** An Android device whose short side is 600 points or more is a tablet (Android's own line for one). */
const androidTablet = Platform.OS === 'android' && Math.min(screen.width, screen.height) >= 600;
/** The web preview speaks as the iPhone app, or as the iPad app with "?device=ipad" (the iPad store pictures). */
const webPad = Platform.OS === 'web' && typeof window !== 'undefined' && /[?&]device=ipad\b/.test(window.location?.search ?? '');
export const DEVICE: DeviceWord = deviceWordFor(Platform.OS, (Platform.OS === 'ios' && Platform.isPad === true) || webPad, androidTablet);

/** Where Pro is bought, and the account a purchase belongs to. */
export const STORE: 'App Store' | 'Google Play' = Platform.OS === 'android' ? 'Google Play' : 'App Store';
export const STORE_ACCOUNT: 'Apple Account' | 'Google Account' = Platform.OS === 'android' ? 'Google Account' : 'Apple Account';

/**
 * Features that exist on one platform only. On Android the app's own native module (iCloud Drive folder backup,
 * Apple's Vision text reading, Quick Look) isn't there; each feature that needs it is hidden rather than offered and
 * then refused.
 */
export const FEATURES = {
  /** Automatic backup to a folder in iCloud Drive. */
  icloudBackup: Platform.OS !== 'android',
} as const;

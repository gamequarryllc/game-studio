import { Platform } from 'react-native';

// What the app calls the device it runs on, in its own words ("Stays on this iPad."). The web preview speaks as the iPhone app.

export type DeviceWord = 'iPhone' | 'iPad' | 'phone' | 'tablet';

export function deviceWordFor(os: string, isPad: boolean, isTablet = false): DeviceWord {
  if (os === 'ios') return isPad ? 'iPad' : 'iPhone';
  if (os === 'android') return isTablet ? 'tablet' : 'phone';
  return 'iPhone';
}

/** "iPhone", "iPad", "phone" or "tablet". */
export const DEVICE: DeviceWord = deviceWordFor(Platform.OS, Platform.OS === 'ios' && Platform.isPad === true);

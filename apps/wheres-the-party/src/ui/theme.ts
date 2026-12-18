import { PixelRatio, Platform, useColorScheme, type TextStyle } from 'react-native';

import type { Tier } from '@/domain/rank';

// The look: a beach-town night out. Warm sand and deep navy by day; the same
// navy as the night sky after dark. Heat is the one loud colour: coral for a
// packed week, amber for a busy one, a quiet sea-green for some buzz.
// Bricolage Grotesque (SIL Open Font License) for headings, the system font
// for everything you read. Art direction: NOTES.md.

export interface Colors {
  page: string;
  card: string;
  sunk: string;
  ink: string;
  ink2: string;
  ink3: string;
  rule: string;
  /** The heat ramp. */
  packed: string;
  busy: string;
  buzz: string;
  onHeat: string;
  /** The main button. */
  button: string;
  onButton: string;
  link: string;
  red: string;
  bar: string;
  scrim: string;
  glass: string;
  glassEdge: string;
  shadow: string;
}

export const LIGHT: Colors = {
  page: '#F6F1E7',
  card: '#FFFDF8',
  sunk: '#ECE4D3',
  ink: '#14213D',
  ink2: '#4A5470',
  ink3: '#8A90A2',
  rule: '#E0D7C3',
  packed: '#E2502F',
  busy: '#E9962B',
  buzz: '#2C8C7E',
  onHeat: '#FFFFFF',
  button: '#14213D',
  onButton: '#F6F1E7',
  link: '#B8432A',
  red: '#B3261E',
  bar: 'rgba(246,241,231,0.95)',
  scrim: 'rgba(10,14,28,0.45)',
  glass: 'rgba(255,253,248,0.94)',
  glassEdge: 'rgba(20,33,61,0.12)',
  shadow: '#000000',
};

export const DARK: Colors = {
  page: '#0D1426',
  card: '#152039',
  sunk: '#1D2A47',
  ink: '#F3EDE1',
  ink2: '#B9BBC6',
  ink3: '#7D8399',
  rule: '#24324F',
  packed: '#FF6A47',
  busy: '#F5AA45',
  buzz: '#43B3A2',
  onHeat: '#0D1426',
  button: '#F3EDE1',
  onButton: '#0D1426',
  link: '#FF8F70',
  red: '#FF6B5E',
  bar: 'rgba(13,20,38,0.95)',
  scrim: 'rgba(0,0,0,0.6)',
  glass: 'rgba(21,32,57,0.94)',
  glassEdge: 'rgba(255,255,255,0.10)',
  shadow: '#000000',
};

export function useTheme() {
  const dark = useColorScheme() === 'dark';
  return { c: dark ? DARK : LIGHT, dark };
}

export function heatColor(tier: Tier, c: Colors): string {
  return tier === 'packed' ? c.packed : tier === 'busy' ? c.busy : c.buzz;
}

export const HAIRLINE = 1 / PixelRatio.get();

export const DISPLAY = 'BricolageGrotesque_800ExtraBold';
export const DISPLAY_BOLD = 'BricolageGrotesque_700Bold';

const sys = Platform.select({ ios: 'System', default: undefined });

export const type = {
  display: { fontFamily: DISPLAY, fontSize: 34, lineHeight: 37, letterSpacing: -0.6 } as TextStyle,
  displaySmall: { fontFamily: DISPLAY, fontSize: 24, lineHeight: 27, letterSpacing: -0.3 } as TextStyle,
  heading: { fontFamily: DISPLAY_BOLD, fontSize: 19, lineHeight: 23, letterSpacing: -0.2 } as TextStyle,
  label: { fontFamily: DISPLAY_BOLD, fontSize: 13, lineHeight: 16, letterSpacing: 0.2 } as TextStyle,
  title: { fontFamily: sys, fontSize: 17, lineHeight: 22, fontWeight: '600' } as TextStyle,
  body: { fontFamily: sys, fontSize: 17, lineHeight: 24 } as TextStyle,
  subhead: { fontFamily: sys, fontSize: 15, lineHeight: 20 } as TextStyle,
  footnote: { fontFamily: sys, fontSize: 13, lineHeight: 18 } as TextStyle,
  caption: { fontFamily: sys, fontSize: 12, lineHeight: 16 } as TextStyle,
};

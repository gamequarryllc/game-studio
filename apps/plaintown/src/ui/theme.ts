import { PixelRatio, Platform, useColorScheme, type TextStyle } from 'react-native';

import { CATEGORY_INFO } from '@/domain/categories';
import type { Category } from '@/domain/types';

// The look: the listings page of a city weekly. Cool newsprint and black ink
// by day; a street at night after dark, with one marquee amber for "what's on"
// and the thing to press. Condensed sign-painter capitals (Big Shoulders) for
// headings and times, the system font for everything you read.
// Art direction: NOTES.md.

export interface Colors {
  page: string;
  card: string;
  sunk: string;
  ink: string;
  ink2: string;
  ink3: string;
  rule: string;
  /** Marquee amber: the highlight for what's on now and for the chosen filter. */
  marquee: string;
  onMarquee: string;
  /** The main button: ink by day, amber by night. */
  button: string;
  onButton: string;
  /** Links and small pressable text. */
  link: string;
  red: string;
  glass: string;
  glassEdge: string;
  scrim: string;
  bar: string;
  shadow: string;
}

export const LIGHT: Colors = {
  page: '#F4F2EC',
  card: '#FFFFFF',
  sunk: '#E7E4DB',
  ink: '#141519',
  ink2: '#4B4E57',
  ink3: '#868A93',
  rule: '#DAD6CB',
  marquee: '#F5B700',
  onMarquee: '#141519',
  button: '#141519',
  onButton: '#F4F2EC',
  link: '#1F4FC4',
  red: '#B3261E',
  glass: 'rgba(250,249,245,0.94)',
  glassEdge: 'rgba(20,21,25,0.12)',
  scrim: 'rgba(10,11,14,0.45)',
  bar: 'rgba(246,244,238,0.95)',
  shadow: '#000000',
};

export const DARK: Colors = {
  page: '#0F1114',
  card: '#191C21',
  sunk: '#23272E',
  ink: '#F1EEE6',
  ink2: '#B4B2AC',
  ink3: '#7E8088',
  rule: '#2B2F37',
  marquee: '#FFC52E',
  onMarquee: '#141519',
  button: '#FFC52E',
  onButton: '#141519',
  link: '#8EB1FF',
  red: '#FF6B5E',
  glass: 'rgba(25,28,33,0.94)',
  glassEdge: 'rgba(255,255,255,0.10)',
  scrim: 'rgba(0,0,0,0.6)',
  bar: 'rgba(17,19,23,0.95)',
  shadow: '#000000',
};

export function useTheme() {
  const dark = useColorScheme() === 'dark';
  return { c: dark ? DARK : LIGHT, dark };
}

export function catColor(cat: Category, dark: boolean): string {
  return dark ? CATEGORY_INFO[cat].dark : CATEGORY_INFO[cat].light;
}

export const HAIRLINE = 1 / PixelRatio.get();

export const DISPLAY = 'BigShouldersDisplay_800ExtraBold';
export const DISPLAY_BOLD = 'BigShouldersDisplay_700Bold';

const sys = Platform.select({ ios: 'System', default: undefined });

export const type = {
  /** Big condensed headings: an event's name on its page, screen titles. */
  display: { fontFamily: DISPLAY, fontSize: 38, lineHeight: 38, letterSpacing: 0.2 } as TextStyle,
  displaySmall: { fontFamily: DISPLAY, fontSize: 26, lineHeight: 27, letterSpacing: 0.3 } as TextStyle,
  /** Times and section heads, set like a listings column. */
  stamp: { fontFamily: DISPLAY_BOLD, fontSize: 15, lineHeight: 17, letterSpacing: 1.2, textTransform: 'uppercase' } as TextStyle,
  title: { fontFamily: sys, fontSize: 17, lineHeight: 22, fontWeight: '600' } as TextStyle,
  body: { fontFamily: sys, fontSize: 17, lineHeight: 24 } as TextStyle,
  subhead: { fontFamily: sys, fontSize: 15, lineHeight: 20 } as TextStyle,
  footnote: { fontFamily: sys, fontSize: 13, lineHeight: 18 } as TextStyle,
  caption: { fontFamily: sys, fontSize: 12, lineHeight: 16 } as TextStyle,
};

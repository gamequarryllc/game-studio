import { Platform, useWindowDimensions, type ViewStyle } from 'react-native';

// One rule for every screen size: an iPhone, an iPad in any window size, and the
// iPhone Duo folded or open. Nothing here asks what the device is; it goes by the
// width and height the app's window has right now, so a rotation, a fold or a
// Split View resize lays the screen out again.

/** The widest a column of text and cards gets: most of an iPad's width, so a large screen is used, short of lines too long to read. */
export const COLUMN = 820;
/** Screens that read as a phone page (welcome, What's New, Pro) keep a phone's width on a large screen. */
export const PAGE = 480;
/** From this width the window is "wide" (an iPad, the Duo open): content sits in a centred column. */
export const WIDE = 700;
/** From this width, with the window wider than tall, a screen with two natural halves puts them side by side. */
export const SPLIT = 900;

/** In the web preview the app stays phone-shaped on a desktop browser, unless the address asks for the full window. */
const WEB_FRAME = Platform.OS === 'web' && !(typeof window !== 'undefined' && /[?&]frame=off\b/.test(window.location?.search ?? ''));
export const WEB_PHONE_WIDTH = 480;

/** Style for a content container: full width on a phone, a centred column on a wide window. */
export const column: ViewStyle = { width: '100%', maxWidth: COLUMN, alignSelf: 'center' };
/** Same, for the phone-sized pages. */
export const page: ViewStyle = { width: '100%', maxWidth: PAGE, alignSelf: 'center' };

export type Layout = {
  /** The app's own width (the window, or the phone frame in the web preview). */
  width: number;
  height: number;
  /** A wide window: content is in a centred column. */
  wide: boolean;
  /** Wide and wider than tall: room for two panes side by side. */
  split: boolean;
  /** How wide a full-width column actually is. */
  columnWidth: number;
};

export function layoutFor(windowWidth: number, height: number, framed = WEB_FRAME): Layout {
  const width = framed ? Math.min(windowWidth, WEB_PHONE_WIDTH) : windowWidth;
  return {
    width,
    height,
    wide: width >= WIDE,
    split: width >= SPLIT && width > height,
    columnWidth: Math.min(width, COLUMN),
  };
}

/** The layout for the window as it is now; it changes with a rotation, a fold or a resize. */
export function useLayout(): Layout {
  const { width, height } = useWindowDimensions();
  return layoutFor(width, height);
}

export const isWebFramed = WEB_FRAME;

import { SymbolView, type SymbolViewProps } from 'expo-symbols';
import type { ColorValue, StyleProp, ViewStyle } from 'react-native';

import { CATEGORY_INFO } from '@/domain/categories';
import type { Category } from '@/domain/types';

// The symbols the app uses. SF Symbols on iPhone; the nearest Material symbol
// on the web preview, since SF Symbols only exist on Apple devices.

type Pair = Exclude<SymbolViewProps['name'], string>;

const ICONS = {
  chevron: { ios: 'chevron.right', web: 'chevron_right' },
  down: { ios: 'chevron.down', web: 'expand_more' },
  up: { ios: 'chevron.up', web: 'expand_less' },
  close: { ios: 'xmark', web: 'close' },
  check: { ios: 'checkmark', web: 'check' },
  search: { ios: 'magnifyingglass', web: 'search' },
  refresh: { ios: 'arrow.clockwise', web: 'refresh' },
  locate: { ios: 'location.fill', web: 'near_me' },
  navigate: { ios: 'arrow.triangle.turn.up.right.diamond.fill', web: 'directions' },
  bookmark: { ios: 'bookmark', web: 'bookmark_border' },
  bookmarkFill: { ios: 'bookmark.fill', web: 'bookmark' },
  share: { ios: 'square.and.arrow.up', web: 'ios_share' },
  link: { ios: 'arrow.up.right.square', web: 'open_in_new' },
  calendarAdd: { ios: 'calendar.badge.plus', web: 'event' },
  calendar: { ios: 'calendar', web: 'calendar_month' },
  clock: { ios: 'clock', web: 'schedule' },
  pin: { ios: 'mappin.and.ellipse', web: 'location_on' },
  ticket: { ios: 'ticket', web: 'confirmation_number' },
  key: { ios: 'key.fill', web: 'key' },
  add: { ios: 'plus', web: 'add' },
  trash: { ios: 'trash', web: 'delete' },
  warning: { ios: 'exclamationmark.triangle.fill', web: 'warning' },
  info: { ios: 'info.circle', web: 'info' },
  flask: { ios: 'flask.fill', web: 'science' },
  hand: { ios: 'hand.raised.fill', web: 'privacy_tip' },
  help: { ios: 'questionmark.circle', web: 'help' },
  list: { ios: 'list.bullet', web: 'list' },
  tabMap: { ios: 'map.fill', web: 'map' },
  tabSaved: { ios: 'bookmark.fill', web: 'bookmark' },
  tabSettings: { ios: 'gearshape.fill', web: 'settings' },
} as const satisfies Record<string, Pair>;

export type IconName = keyof typeof ICONS;

export function Icon({ name, size = 20, color, style }: { name: IconName; size?: number; color: ColorValue; style?: StyleProp<ViewStyle> }) {
  const pair = ICONS[name];
  return <SymbolView name={{ ios: pair.ios, android: pair.web, web: pair.web }} size={size} tintColor={color} style={style} />;
}

export function CategoryIcon({ category, size = 18, color, style }: { category: Category; size?: number; color: ColorValue; style?: StyleProp<ViewStyle> }) {
  const info = CATEGORY_INFO[category];
  const name = { ios: info.sf, android: info.web, web: info.web } as Pair;
  return <SymbolView name={name} size={size} tintColor={color} style={style} />;
}

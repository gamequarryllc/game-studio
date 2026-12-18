import { SymbolView, type SymbolViewProps } from 'expo-symbols';
import type { ColorValue, StyleProp, ViewStyle } from 'react-native';

// SF Symbols on iPhone; the nearest Material symbol on the web preview.

type Pair = Exclude<SymbolViewProps['name'], string>;

const ICONS = {
  calendar: { ios: 'calendar', web: 'calendar_month' },
  back: { ios: 'chevron.left', web: 'arrow_back' },
  chevron: { ios: 'chevron.right', web: 'chevron_right' },
  close: { ios: 'xmark', web: 'close' },
  check: { ios: 'checkmark', web: 'check' },
  bookmark: { ios: 'bookmark', web: 'bookmark_border' },
  bookmarkFill: { ios: 'bookmark.fill', web: 'bookmark' },
  link: { ios: 'arrow.up.right', web: 'open_in_new' },
  pin: { ios: 'mappin', web: 'location_on' },
  pinDrop: { ios: 'mappin.and.ellipse', web: 'add_location' },
  info: { ios: 'info.circle', web: 'info' },
  trash: { ios: 'trash', web: 'delete' },
  hand: { ios: 'hand.raised.fill', web: 'privacy_tip' },
  people: { ios: 'person.3.fill', web: 'groups' },
  share: { ios: 'square.and.arrow.up', web: 'ios_share' },
  heart: { ios: 'heart', web: 'favorite_border' },
  heartFill: { ios: 'heart.fill', web: 'favorite' },
  map: { ios: 'map.fill', web: 'map' },
  list: { ios: 'list.bullet', web: 'format_list_bulleted' },
  search: { ios: 'magnifyingglass', web: 'search' },
  settings: { ios: 'gearshape', web: 'settings' },
  grid: { ios: 'square.grid.2x2.fill', web: 'apps' },
  beach: { ios: 'beach.umbrella.fill', web: 'beach_access' },
  city: { ios: 'building.2.fill', web: 'location_city' },
  lake: { ios: 'sailboat.fill', web: 'sailing' },
  desert: { ios: 'sun.dust.fill', web: 'landscape' },
  school: { ios: 'graduationcap.fill', web: 'school' },
} as const satisfies Record<string, Pair>;

export type IconName = keyof typeof ICONS;

export function Icon({ name, size = 20, color, style }: { name: IconName; size?: number; color: ColorValue; style?: StyleProp<ViewStyle> }) {
  const pair = ICONS[name];
  return <SymbolView name={{ ios: pair.ios, android: pair.web, web: pair.web }} size={size} tintColor={color} style={style} />;
}

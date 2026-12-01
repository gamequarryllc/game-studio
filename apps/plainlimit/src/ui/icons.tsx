import { SymbolView } from 'expo-symbols';
import { View } from 'react-native';

import type { SFSymbol } from './tipDemos/parts';

// The small pictures on rows and choices. On an iPhone they are Apple's own
// symbols; the web preview (and the App Store pictures taken from it) draws
// look-alikes: icons.web.tsx.

export type IconName = 'essentials' | 'lock' | 'recharge' | 'widget' | 'tips' | 'pro' | 'secondThought' | 'lockMessage' | 'sums' | 'history' | 'pass' | 'warn' | 'phone' | 'message' | 'map' | 'iphone' | 'battery' | 'bell' | 'bellOff' | 'refresh' | 'edit' | 'check' | 'streak' | 'video' | 'game' | 'social' | 'arrow' | 'pushUps' | 'typing' | 'pause' | 'earn' | 'tag' | 'morning' | 'photos' | 'grayscale';

const SF: Record<IconName, SFSymbol> = {
  essentials: 'heart.fill',
  lock: 'lock.fill',
  recharge: 'sunrise.fill',
  widget: 'square.grid.2x2.fill',
  tips: 'lightbulb.fill',
  pro: 'star.fill',
  secondThought: 'hand.raised.fill',
  lockMessage: 'text.bubble.fill',
  sums: 'plus.forwardslash.minus',
  history: 'chart.bar.fill',
  pass: 'ticket.fill',
  warn: 'exclamationmark.triangle.fill',
  phone: 'phone.fill',
  message: 'message.fill',
  map: 'map.fill',
  iphone: 'iphone',
  battery: 'battery.75percent',
  bell: 'bell.fill',
  bellOff: 'bell.slash.fill',
  refresh: 'arrow.clockwise',
  edit: 'pencil',
  check: 'checkmark',
  streak: 'flame.fill',
  video: 'play.fill',
  game: 'gamecontroller.fill',
  social: 'person.2.fill',
  arrow: 'arrow.right',
  // There is no push-up figure among Apple's symbols; this one is a workout.
  pushUps: 'figure.strengthtraining.functional',
  typing: 'keyboard.fill',
  pause: 'hourglass',
  earn: 'bolt.fill',
  tag: 'wave.3.right.circle.fill',
  morning: 'sun.max.fill',
  photos: 'photo.on.rectangle.angled',
  grayscale: 'circle.lefthalf.filled',
};

export function Icon({ name, size, color }: { name: IconName; size: number; color: string }) {
  return (
    <SymbolView
      name={{ ios: SF[name] }}
      size={size}
      tintColor={color}
      resizeMode="scaleAspectFit"
      style={{ width: size, height: size }}
      fallback={<View style={{ width: size * 0.5, height: size * 0.5, borderRadius: size * 0.25, backgroundColor: color }} />}
    />
  );
}

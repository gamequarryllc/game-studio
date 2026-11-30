import { View } from 'react-native';

import { Icon } from './icons';
import { c } from './theme';

// How a tag is scanned, drawn plainly: the top of an iPhone held against a
// tag on the wall. On the tag's screens and where it is paired. Drawn for
// 220 by 112 points, times `k`.

export function TagPicture({ accent, k = 1 }: { accent: string; k?: number }) {
  return (
    <View accessible accessibilityRole="image" accessibilityLabel="The top of an iPhone held against an NFC tag." style={{ width: 220 * k, height: 112 * k, alignSelf: 'center', flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 14 * k }}>
      {/* The phone, upright, its top toward the tag. */}
      <View style={{ width: 58 * k, height: 108 * k, borderRadius: 14 * k, borderWidth: 3 * k, borderColor: c.ink, alignItems: 'center', paddingTop: 7 * k }}>
        <View style={{ width: 18 * k, height: 5 * k, borderRadius: 3 * k, backgroundColor: c.ink }} />
      </View>
      {/* What passes between them. */}
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6 * k }}>
        {[0.35, 0.6, 0.9].map((opacity) => (
          <View key={opacity} style={{ width: 6 * k, height: 6 * k, borderRadius: 3 * k, backgroundColor: accent, opacity }} />
        ))}
      </View>
      {/* The tag: a round sticker. */}
      <View style={{ width: 68 * k, height: 68 * k, borderRadius: 34 * k, backgroundColor: accent, alignItems: 'center', justifyContent: 'center', shadowColor: accent, shadowOpacity: 0.7, shadowRadius: 12 * k, shadowOffset: { width: 0, height: 0 } }}>
        <Icon name="tag" size={34 * k} color={c.onTone} />
      </View>
    </View>
  );
}

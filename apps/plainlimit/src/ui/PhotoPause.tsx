import { Image, Pressable, StyleSheet, Text, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { photoWords } from '@/domain/photos';
import { tap } from '@/platform/haptics';
import { photoUri } from '@/platform/photos';

import { display } from './theme';

// One of the person's own photos, full screen, before more time is earned on
// an empty battery (src/domain/photos.ts): a question over it, and the two
// ways on at the foot, the safe one first. Also drawn small, as the preview on
// the photos screen.

export function PhotoPause({ photo, minutes, onStop, onGoOn }: { photo: string; minutes: number; onStop: () => void; onGoOn: () => void }) {
  const insets = useSafeAreaInsets();
  const words = photoWords(minutes);
  return (
    <View style={styles.page}>
      <Image source={{ uri: photoUri(photo) }} resizeMode="cover" style={StyleSheet.absoluteFill} accessibilityIgnoresInvertColors />
      {/* Dark at the top and the foot, so the words read on any photo. */}
      <Fade edge="top" height={insets.top + 260} strength={0.72} />
      <Fade edge="bottom" height={insets.bottom + 240} strength={0.8} />
      <View style={{ paddingTop: insets.top + 36, paddingHorizontal: 24, gap: 8 }}>
        <Text accessibilityRole="header" style={styles.title}>
          {words.title}
        </Text>
        <Text style={styles.line}>{words.line}</Text>
      </View>
      <View style={{ flex: 1 }} />
      <View style={{ paddingHorizontal: 24, paddingBottom: insets.bottom + 28, gap: 6 }}>
        <Pressable
          accessibilityRole="button"
          onPress={() => {
            tap();
            onStop();
          }}
          style={({ pressed }) => [styles.primary, pressed ? { opacity: 0.85 } : null]}>
          <Text style={styles.primaryText}>Put it down</Text>
        </Pressable>
        <Pressable
          accessibilityRole="button"
          onPress={() => {
            tap();
            onGoOn();
          }}
          style={({ pressed }) => [styles.secondary, pressed ? { opacity: 0.6 } : null]}>
          <Text style={styles.secondaryText}>Earn {minutes} minutes anyway</Text>
        </Pressable>
      </View>
    </View>
  );
}

/** The same, small, with no buttons: the preview on the photos screen. */
export function PhotoPausePreview({ photo, minutes, width }: { photo: string; minutes: number; width: number }) {
  const words = photoWords(minutes);
  const height = Math.round(width * 1.25);
  return (
    <View accessible accessibilityRole="image" accessibilityLabel={`Your photo, with "${words.title}" over it`} style={[styles.preview, { width, height }]}>
      <Image source={{ uri: photoUri(photo) }} resizeMode="cover" style={StyleSheet.absoluteFill} />
      <Fade edge="top" height={height * 0.55} strength={0.7} />
      <View style={{ padding: 16, gap: 4 }}>
        <Text style={[styles.title, { fontSize: 26, lineHeight: 28 }]}>{words.title}</Text>
        <Text style={[styles.line, { fontSize: 14, lineHeight: 19 }]}>{words.line}</Text>
      </View>
    </View>
  );
}

/**
 * Black toward one edge, so the words read on any photo: solid where the words
 * are, then fading out so the photo shows. Drawn in bands on whole points (the
 * app has no gradients), which keeps their seams from showing.
 */
function Fade({ edge, height, strength }: { edge: 'top' | 'bottom'; height: number; strength: number }) {
  const bands = 24;
  const band = Math.ceil(height / bands);
  return (
    <View pointerEvents="none" style={[styles.fade, edge === 'top' ? { top: 0 } : { bottom: 0 }, { height: band * bands }]}>
      {Array.from({ length: bands }, (_, i) => {
        // How far from the edge, 0 to 1: solid for the first two fifths, then easing out.
        const t = (edge === 'top' ? i : bands - 1 - i) / (bands - 1);
        const fade = t < 0.4 ? 0 : (t - 0.4) / 0.6;
        const opacity = strength * (1 - fade * fade * (3 - 2 * fade));
        return <View key={i} style={{ position: 'absolute', left: 0, right: 0, top: i * band, height: band, backgroundColor: '#000', opacity }} />;
      })}
    </View>
  );
}

const styles = StyleSheet.create({
  page: { flex: 1, backgroundColor: '#000' },
  fade: { position: 'absolute', left: 0, right: 0 },
  title: { fontFamily: display.bold, fontSize: 40, lineHeight: 42, letterSpacing: -1.2, color: '#FFFFFF' },
  line: { fontSize: 17, lineHeight: 23, fontWeight: '500', color: '#F2F3F1' },
  primary: { minHeight: 58, borderRadius: 29, backgroundColor: '#FFFFFF', alignItems: 'center', justifyContent: 'center' },
  primaryText: { fontSize: 17, fontWeight: '700', color: '#10120F' },
  secondary: { minHeight: 50, alignItems: 'center', justifyContent: 'center' },
  secondaryText: { fontSize: 16, fontWeight: '600', color: '#FFFFFF', textDecorationLine: 'underline' },
  preview: { borderRadius: 22, overflow: 'hidden', backgroundColor: '#000', alignSelf: 'center' },
});

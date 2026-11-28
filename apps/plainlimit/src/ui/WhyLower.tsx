import { useEffect, useState } from 'react';
import { Animated, Easing, Pressable, StyleSheet, Text, View } from 'react-native';

import { whyLines, whyTitle } from './countWords';
import { BigButton, IconTile, tiles, type RowIcon } from './kit';
import { useReducedMotion } from './motion';
import { c, display } from './theme';

const PICTURES: RowIcon[] = [
  { name: 'essentials', bg: tiles.green },
  { name: 'recharge', bg: tiles.orange },
  { name: 'history', bg: tiles.purple },
];

/**
 * Why the goal screen's figures are lower than the iPhone's own Screen Time: three lines on a sheet that comes up
 * from the foot of the screen, over everything, and goes at "Got it" or a tap outside it. (The owner's pick of four
 * drafts, 2026-11-28: the screen stays clean, and the answer is a tap away. The words are in countWords.ts.)
 *
 * It is a view of the screen's own, laid over the rest, and not a second window: the phone's pictures under it are
 * covered like anything else (the goal's line already lies over the phone's chart).
 */
export function WhyLower({ kept, recharge, tone, bottom, onClose }: { kept: number; recharge: string; tone: string; /** Room under the button: the home bar's. */ bottom: number; onClose: () => void }) {
  const reduced = useReducedMotion();
  const [shown] = useState(() => new Animated.Value(0));
  useEffect(() => {
    const run = Animated.timing(shown, { toValue: 1, duration: reduced ? 0 : 220, easing: Easing.out(Easing.cubic), useNativeDriver: true });
    run.start();
    return () => run.stop();
  }, [shown, reduced]);
  const lines = whyLines(kept, recharge);
  return (
    <Animated.View style={[StyleSheet.absoluteFill, styles.dim, { opacity: shown }]}>
      {/* A tap on the dimmed screen closes it; a screen reader has the button. */}
      <Pressable accessible={false} importantForAccessibility="no" onPress={onClose} style={StyleSheet.absoluteFill} />
      <Animated.View
        accessibilityViewIsModal
        onAccessibilityEscape={onClose}
        style={[styles.sheet, { paddingBottom: bottom, transform: [{ translateY: shown.interpolate({ inputRange: [0, 1], outputRange: [reduced ? 0 : 36, 0] }) }] }]}>
        <View style={styles.grip} />
        <Text accessibilityRole="header" style={styles.title}>
          {whyTitle(kept)}
        </Text>
        {lines.map((words, i) => (
          <View key={words} accessible accessibilityLabel={words} style={styles.line}>
            <IconTile icon={PICTURES[i]} size={38} />
            <Text style={styles.words}>{words}</Text>
          </View>
        ))}
        <BigButton tone={tone} label="Got it" onPress={onClose} />
      </Animated.View>
    </Animated.View>
  );
}

const styles = StyleSheet.create({
  dim: { backgroundColor: 'rgba(0,0,0,0.62)', justifyContent: 'flex-end' },
  sheet: { backgroundColor: '#1B1D20', borderTopLeftRadius: 28, borderTopRightRadius: 28, paddingHorizontal: 24, paddingTop: 12, gap: 18 },
  grip: { alignSelf: 'center', width: 40, height: 5, borderRadius: 3, backgroundColor: 'rgba(255,255,255,0.25)' },
  title: { fontFamily: display.bold, fontSize: 26, lineHeight: 31, letterSpacing: -0.4, color: c.ink },
  line: { flexDirection: 'row', alignItems: 'center', gap: 14 },
  words: { flex: 1, fontSize: 16, lineHeight: 22, color: c.ink },
});

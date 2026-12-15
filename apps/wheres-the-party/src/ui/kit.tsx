import type { ReactNode } from 'react';
import { Pressable, StyleSheet, Text, View, type StyleProp, type ViewStyle } from 'react-native';

import { TIER_LABEL, type Tier } from '@/domain/rank';
import type { Certainty } from '@/domain/types';
import { tap } from '@/platform/haptics';

import { Icon, type IconName } from './Icon';
import { HAIRLINE, heatColor, type, useTheme } from './theme';

export const PAD = 20;

export function SectionTitle({ children, style }: { children: ReactNode; style?: StyleProp<ViewStyle> }) {
  const { c } = useTheme();
  return (
    <View style={[{ marginTop: 28, marginBottom: 6, marginHorizontal: PAD }, style]}>
      <Text accessibilityRole="header" style={[type.heading, { color: c.ink }]}>
        {children}
      </Text>
    </View>
  );
}

export function Note({ children, style }: { children: ReactNode; style?: StyleProp<ViewStyle> }) {
  const { c } = useTheme();
  return (
    <View style={style}>
      <Text style={[type.footnote, { color: c.ink2 }]}>{children}</Text>
    </View>
  );
}

/** The heat stamp on a card: Packed, Busy or Some buzz. */
export function TierTag({ tier }: { tier: Tier }) {
  const { c } = useTheme();
  const color = heatColor(tier, c);
  return (
    <View style={[styles.tag, { backgroundColor: color }]}>
      <Text style={[type.label, { color: c.onHeat }]}>{TIER_LABEL[tier]}</Text>
    </View>
  );
}

/** Says whether a fact is a confirmed date or last years' pattern. */
export function CertaintyTag({ certainty }: { certainty: Certainty }) {
  const { c } = useTheme();
  const confirmed = certainty === 'confirmed';
  return (
    <View style={[styles.cert, { borderColor: confirmed ? c.ink : c.ink3, borderStyle: confirmed ? 'solid' : 'dashed' }]}>
      <Text style={[type.caption, { color: confirmed ? c.ink : c.ink2, fontWeight: '600' }]}>{confirmed ? 'Confirmed' : 'Usual pattern'}</Text>
    </View>
  );
}

export function Chip({ label, selected, onPress, testID, floating }: { label: string; selected: boolean; onPress: () => void; testID?: string; floating?: boolean }) {
  const { c } = useTheme();
  return (
    <Pressable
      testID={testID}
      accessibilityRole="button"
      accessibilityState={{ selected }}
      onPress={() => {
        tap();
        onPress();
      }}
      style={[styles.chip, selected ? { backgroundColor: c.ink, borderColor: c.ink } : { borderColor: floating ? c.card : c.rule, backgroundColor: c.card }, floating && styles.floating]}>
      <Text style={[type.subhead, { color: selected ? c.page : c.ink, fontWeight: selected ? '600' : '400' }]}>{label}</Text>
    </Pressable>
  );
}

export function Button({ label, onPress, icon, kind = 'primary', testID, style }: { label: string; onPress: () => void; icon?: IconName; kind?: 'primary' | 'plain'; testID?: string; style?: StyleProp<ViewStyle> }) {
  const { c } = useTheme();
  const primary = kind === 'primary';
  return (
    <Pressable
      testID={testID}
      accessibilityRole="button"
      onPress={() => {
        tap();
        onPress();
      }}
      style={({ pressed }) => [styles.button, primary ? { backgroundColor: c.button } : { borderColor: c.rule, borderWidth: 1 }, { opacity: pressed ? 0.7 : 1 }, style]}>
      {icon ? <Icon name={icon} size={17} color={primary ? c.onButton : c.ink} /> : null}
      <Text style={[type.title, { color: primary ? c.onButton : c.ink }]}>{label}</Text>
    </Pressable>
  );
}

export function Row({ title, subtitle, onPress, trailing, testID, last, destructive }: { title: string; subtitle?: string; onPress?: () => void; trailing?: ReactNode; testID?: string; last?: boolean; destructive?: boolean }) {
  const { c } = useTheme();
  const body = (
    <View style={[styles.row, !last && { borderBottomWidth: HAIRLINE, borderBottomColor: c.rule }]}>
      <View style={{ flex: 1, minWidth: 0 }}>
        <Text style={[type.body, { color: destructive ? c.red : c.ink }]} numberOfLines={2}>
          {title}
        </Text>
        {subtitle ? (
          <Text style={[type.footnote, { color: c.ink2, marginTop: 1 }]} numberOfLines={3}>
            {subtitle}
          </Text>
        ) : null}
      </View>
      {trailing}
      {onPress && !destructive ? <Icon name="chevron" size={13} color={c.ink3} style={{ marginLeft: 8 }} /> : null}
    </View>
  );
  if (!onPress) return <View testID={testID}>{body}</View>;
  return (
    <Pressable testID={testID} accessibilityRole="button" onPress={() => { tap(); onPress(); }} style={({ pressed }) => ({ opacity: pressed ? 0.55 : 1 })}>
      {body}
    </Pressable>
  );
}

const styles = StyleSheet.create({
  tag: { paddingHorizontal: 9, paddingVertical: 4, borderRadius: 6, alignSelf: 'flex-start' },
  cert: { paddingHorizontal: 7, paddingVertical: 2, borderRadius: 5, borderWidth: 1, alignSelf: 'flex-start' },
  chip: { paddingHorizontal: 14, paddingVertical: 7, borderRadius: 18, borderWidth: 1 },
  floating: { shadowColor: '#000', shadowOpacity: 0.12, shadowRadius: 6, shadowOffset: { width: 0, height: 2 }, elevation: 3 },
  button: { flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 8, paddingVertical: 14, paddingHorizontal: 18, borderRadius: 12 },
  row: { flexDirection: 'row', alignItems: 'center', paddingVertical: 13, minHeight: 52 },
});

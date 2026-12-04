import type { ReactNode } from 'react';
import { ActivityIndicator, Pressable, StyleSheet, Switch, Text, View, type StyleProp, type TextStyle, type ViewStyle } from 'react-native';

import { CATEGORY_INFO } from '@/domain/categories';
import type { Category } from '@/domain/types';
import { tap } from '@/platform/haptics';

import { CategoryIcon, Icon, type IconName } from './Icon';
import { catColor, HAIRLINE, type, useTheme } from './theme';

// The pieces the screens are built from. Sections read like columns in a
// listings page: a heavy rule, a condensed heading, then plain rows.

export const PAD = 18;

export function Section({ title, children, trailing, style, testID }: { title: string; children: ReactNode; trailing?: ReactNode; style?: StyleProp<ViewStyle>; testID?: string }) {
  const { c } = useTheme();
  return (
    <View style={[{ marginTop: 28, marginHorizontal: PAD }, style]} testID={testID}>
      <View style={[styles.sectionHead, { borderTopColor: c.ink }]}>
        <Text accessibilityRole="header" style={[type.stamp, { color: c.ink, flex: 1 }]}>
          {title}
        </Text>
        {trailing}
      </View>
      {children}
    </View>
  );
}

export function Note({ children, style }: { children: ReactNode; style?: StyleProp<TextStyle> }) {
  const { c } = useTheme();
  return <Text style={[type.footnote, { color: c.ink2, marginTop: 8 }, style]}>{children}</Text>;
}

export function Rule() {
  const { c } = useTheme();
  return <View style={{ height: HAIRLINE, backgroundColor: c.rule }} />;
}

export function Row({
  title,
  subtitle,
  icon,
  value,
  chevron,
  onPress,
  destructive,
  trailing,
  testID,
  last,
}: {
  title: string;
  subtitle?: string;
  icon?: IconName;
  value?: string;
  chevron?: boolean;
  onPress?: () => void;
  destructive?: boolean;
  trailing?: ReactNode;
  testID?: string;
  last?: boolean;
}) {
  const { c } = useTheme();
  const body = (
    <View style={[styles.row, !last && { borderBottomWidth: HAIRLINE, borderBottomColor: c.rule }]}>
      {icon ? <Icon name={icon} size={19} color={destructive ? c.red : c.ink2} style={{ marginRight: 12 }} /> : null}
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
      {value ? (
        <Text style={[type.subhead, { color: c.ink3, marginLeft: 10, maxWidth: 150 }]} numberOfLines={1}>
          {value}
        </Text>
      ) : null}
      {trailing}
      {chevron ? <Icon name="chevron" size={13} color={c.ink3} style={{ marginLeft: 8 }} /> : null}
    </View>
  );
  if (!onPress) return <View testID={testID}>{body}</View>;
  return (
    <Pressable
      testID={testID}
      accessibilityRole="button"
      onPress={() => {
        tap();
        onPress();
      }}
      style={({ pressed }) => ({ opacity: pressed ? 0.55 : 1 })}>
      {body}
    </Pressable>
  );
}

export function SwitchRow({ title, subtitle, value, onChange, testID, last }: { title: string; subtitle?: string; value: boolean; onChange: (v: boolean) => void; testID?: string; last?: boolean }) {
  const { c, dark } = useTheme();
  return (
    <Row
      title={title}
      subtitle={subtitle}
      last={last}
      testID={testID}
      trailing={
        <Switch
          accessibilityLabel={title}
          value={value}
          onValueChange={(v) => {
            tap();
            onChange(v);
          }}
          trackColor={{ true: dark ? c.marquee : c.ink, false: c.sunk }}
          thumbColor="#FFFFFF"
          {...({ activeThumbColor: '#FFFFFF' } as object)}
        />
      }
    />
  );
}

export function Button({
  label,
  onPress,
  icon,
  kind = 'primary',
  busy,
  disabled,
  testID,
  style,
}: {
  label: string;
  onPress: () => void;
  icon?: IconName;
  kind?: 'primary' | 'secondary' | 'plain';
  busy?: boolean;
  disabled?: boolean;
  testID?: string;
  style?: StyleProp<ViewStyle>;
}) {
  const { c } = useTheme();
  const bg = kind === 'primary' ? c.button : kind === 'secondary' ? c.sunk : 'transparent';
  const fg = kind === 'primary' ? c.onButton : c.ink;
  return (
    <Pressable
      testID={testID}
      accessibilityRole="button"
      accessibilityState={{ disabled: !!disabled, busy: !!busy }}
      disabled={disabled || busy}
      onPress={() => {
        tap();
        onPress();
      }}
      style={({ pressed }) => [styles.button, { backgroundColor: bg, opacity: disabled ? 0.4 : pressed ? 0.75 : 1 }, style]}>
      {busy ? <ActivityIndicator color={fg} /> : icon ? <Icon name={icon} size={18} color={fg} /> : null}
      <Text style={[type.title, { color: fg }]}>{label}</Text>
    </Pressable>
  );
}

/** A filter chip. Chosen chips are filled; time chips fill with marquee amber, kind chips with their own ink. */
export function Chip({
  label,
  selected,
  onPress,
  category,
  count,
  testID,
}: {
  label: string;
  selected: boolean;
  onPress: () => void;
  category?: Category;
  count?: number;
  testID?: string;
}) {
  const { c, dark } = useTheme();
  const ink = category ? catColor(category, dark) : c.ink;
  const bg = selected ? (category ? ink : c.marquee) : c.glass;
  const fg = selected ? (category ? '#FFFFFF' : c.onMarquee) : c.ink;
  return (
    <Pressable
      testID={testID}
      accessibilityRole="button"
      accessibilityState={{ selected }}
      accessibilityLabel={count !== undefined ? `${label}, ${count}` : label}
      onPress={() => {
        tap();
        onPress();
      }}
      style={({ pressed }) => [
        styles.chip,
        { backgroundColor: bg, borderColor: selected ? bg : c.glassEdge, opacity: pressed ? 0.7 : 1 },
      ]}>
      {category ? <CategoryIcon category={category} size={14} color={selected ? '#FFFFFF' : ink} /> : null}
      <Text style={[styles.chipText, { color: fg }]} numberOfLines={1}>
        {label}
      </Text>
      {count !== undefined && count > 0 ? <Text style={[styles.chipCount, { color: selected ? fg : c.ink3 }]}>{count}</Text> : null}
    </Pressable>
  );
}

/** The kind of an event, as a small inked label. */
export function KindTag({ category, style }: { category: Category; style?: StyleProp<ViewStyle> }) {
  const { dark } = useTheme();
  const ink = catColor(category, dark);
  return (
    <View style={[styles.kindTag, style]}>
      <CategoryIcon category={category} size={13} color={ink} />
      <Text style={[type.stamp, { color: ink, fontSize: 13, lineHeight: 15 }]}>{CATEGORY_INFO[category].label}</Text>
    </View>
  );
}

/** A round control floating over the map. */
export function FloatButton({ icon, onPress, label, testID }: { icon: IconName; onPress: () => void; label: string; testID?: string }) {
  const { c } = useTheme();
  return (
    <Pressable
      testID={testID}
      accessibilityRole="button"
      accessibilityLabel={label}
      onPress={() => {
        tap();
        onPress();
      }}
      style={({ pressed }) => [styles.float, { backgroundColor: c.glass, borderColor: c.glassEdge, opacity: pressed ? 0.7 : 1 }]}>
      <Icon name={icon} size={18} color={c.ink} />
    </Pressable>
  );
}

const styles = StyleSheet.create({
  sectionHead: { flexDirection: 'row', alignItems: 'center', borderTopWidth: 2, paddingTop: 7, paddingBottom: 4 },
  row: { flexDirection: 'row', alignItems: 'center', minHeight: 50, paddingVertical: 10 },
  button: { flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 8, minHeight: 50, borderRadius: 12, paddingHorizontal: 18 },
  chip: { flexDirection: 'row', alignItems: 'center', gap: 5, height: 34, paddingHorizontal: 12, borderRadius: 17, borderWidth: HAIRLINE },
  chipText: { fontSize: 15, fontWeight: '600' },
  chipCount: { fontSize: 13, fontWeight: '600', fontVariant: ['tabular-nums'] },
  kindTag: { flexDirection: 'row', alignItems: 'center', gap: 5 },
  float: { width: 42, height: 42, borderRadius: 21, alignItems: 'center', justifyContent: 'center', borderWidth: HAIRLINE },
});

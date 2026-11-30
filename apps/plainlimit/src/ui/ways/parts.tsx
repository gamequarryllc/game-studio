import { StyleSheet, Text, View } from 'react-native';

import { c, display } from '@/ui/theme';

/** The heading of the unlock screen and the line under it, the same for every way. */
export function WayHeader({ title, lead }: { title: string; lead: string }) {
  return (
    <View style={{ gap: 10 }}>
      <Text accessibilityRole="header" style={styles.title}>
        {title}
      </Text>
      <Text style={styles.lead}>{lead}</Text>
    </View>
  );
}

const styles = StyleSheet.create({
  title: { fontFamily: display.bold, fontSize: 40, lineHeight: 42, letterSpacing: -1.2, color: c.ink },
  lead: { fontSize: 16, lineHeight: 22, color: c.ink2 },
});

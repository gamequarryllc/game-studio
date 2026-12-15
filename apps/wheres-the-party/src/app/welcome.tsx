import { useRouter } from 'expo-router';
import { ScrollView, Text, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { store } from '@/state/store';
import { Button, PAD } from '@/ui/kit';
import { type, useTheme } from '@/ui/theme';

// First run: what the app does in three lines, and the 18+ question.

export default function Welcome() {
  const { c } = useTheme();
  const insets = useSafeAreaInsets();
  const router = useRouter();
  return (
    <ScrollView style={{ flex: 1, backgroundColor: c.page }} contentContainerStyle={{ flexGrow: 1, padding: PAD, paddingTop: insets.top + 48, paddingBottom: insets.bottom + 24 }}>
      <View style={{ flex: 1 }}>
        <View style={{ flexDirection: 'row', gap: 6, marginBottom: 22 }}>
          {[c.buzz, c.busy, c.packed].map((color) => (
            <View key={color} style={{ width: 28, height: 10, borderRadius: 3, backgroundColor: color }} />
          ))}
        </View>
        <Text style={[type.display, { color: c.ink }]}>Pick your week.{'\n'}See where everyone’s going.</Text>
        <Text style={[type.body, { color: c.ink2, marginTop: 18 }]}>
          Spring break, festivals, big games and holiday weekends across the U.S., ranked for the week you’re free. Tap Interested or Going, and drop a pin roughly where you’d stay.
        </Text>
        <Text style={[type.footnote, { color: c.ink2, marginTop: 14 }]}>
          No account and no name. Your pin is kept as an area of a few blocks, never the exact spot.
        </Text>
      </View>
      <Text style={[type.footnote, { color: c.ink3, marginBottom: 12, textAlign: 'center' }]}>This app is for people 18 and older.</Text>
      <Button
        testID="welcome-adult"
        label="I’m 18 or older"
        onPress={() => {
          store.update((d) => ({ ...d, adult: true }));
          router.replace('/');
        }}
      />
    </ScrollView>
  );
}

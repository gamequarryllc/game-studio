import { useRouter } from 'expo-router';
import { Text, View } from 'react-native';

import { Button, PAD } from '@/ui/kit';
import { type, useTheme } from '@/ui/theme';

export default function NotFound() {
  const { c } = useTheme();
  const router = useRouter();
  return (
    <View style={{ flex: 1, padding: PAD, justifyContent: 'center', gap: 14, backgroundColor: c.page }}>
      <Text style={[type.displaySmall, { color: c.ink }]}>Nothing here</Text>
      <Button label="Back to the map" kind="secondary" onPress={() => router.replace('/')} />
    </View>
  );
}

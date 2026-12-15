import { Link } from 'expo-router';
import { Text, View } from 'react-native';

import { type, useTheme } from '@/ui/theme';

export default function NotFound() {
  const { c } = useTheme();
  return (
    <View style={{ flex: 1, alignItems: 'center', justifyContent: 'center', gap: 12, backgroundColor: c.page }}>
      <Text style={[type.title, { color: c.ink }]}>That page isn’t here.</Text>
      <Link href="/" style={[type.body, { color: c.link }]}>
        Back to the weeks
      </Link>
    </View>
  );
}

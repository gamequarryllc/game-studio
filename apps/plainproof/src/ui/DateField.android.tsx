import { DateTimePickerAndroid } from '@react-native-community/datetimepicker';
import { Pressable, Text, View } from 'react-native';

import { displayYmd, fromYmd, toYmd } from '@/domain/dates';

import { Icon } from './Icon';
import { space, type, useTheme } from './theme';

// Android has no compact date picker: the row shows the date, and tapping it opens the system's date dialog.

export function DateField({
  value,
  onChange,
  testID,
  future,
}: {
  value: string | null;
  onChange: (ymd: string | null) => void;
  testID?: string;
  future?: boolean;
  label?: string;
}) {
  const { c } = useTheme();
  const open = () => {
    const start = value ? fromYmd(value) : new Date();
    if (!value && future) start.setFullYear(start.getFullYear() + 1);
    DateTimePickerAndroid.open({
      value: start,
      mode: 'date',
      maximumDate: future ? undefined : new Date(),
      onValueChange: (_event, date) => onChange(toYmd(date)),
    });
  };
  return (
    <View style={{ flexDirection: 'row', alignItems: 'center', gap: space.s }}>
      <Pressable testID={testID} accessibilityRole="button" onPress={open} hitSlop={8}>
        <Text style={[type.body, { color: c.green }]}>{value ? displayYmd(value) : 'Add date'}</Text>
      </Pressable>
      {value ? (
        <Pressable accessibilityRole="button" accessibilityLabel="Remove date" onPress={() => onChange(null)} hitSlop={10}>
          <Icon name="clear" size={18} color={c.ink3} />
        </Pressable>
      ) : null}
    </View>
  );
}

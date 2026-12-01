import { useState } from 'react';
import { Linking, StyleSheet, Text, View } from 'react-native';

import { tap } from '@/platform/haptics';
import { readNumber, save } from '@/platform/saved';

import { BigButton } from './kit';
import { c } from './theme';

// One tap to turn the screen gray (the owner, 2026-11-28). An iOS app can't
// change the phone's settings or open a page deep in the Settings app, but it
// can run a shortcut: the Shortcuts app's "Set Color Filters" action switches
// Color Filters, whose filter is Grayscale unless it was changed. So the first
// tap adds a shortcut named "Grayscale" once, and from then on the button runs
// it and comes back here (shortcuts://x-callback-url/run-shortcut).

/** The shortcut's name: what the button runs. */
export const SHORTCUT_NAME = 'Grayscale';

/**
 * A ready-made shortcut to add with one tap: an iCloud link to it
 * (https://www.icloud.com/shortcuts/...). It can only be made on an iPhone, in
 * the Shortcuts app (Share > Copy iCloud Link), so it is an owner action
 * (NOTES.md). Until it is set, the button opens a new shortcut and says the
 * three steps to make it.
 */
export const SHORTCUT_LINK: string | null = null;

const RUN = `shortcuts://x-callback-url/run-shortcut?name=${encodeURIComponent(SHORTCUT_NAME)}&x-success=${encodeURIComponent('plainlimit://tips')}`;
const NEW = 'shortcuts://create-shortcut';

export function GrayscaleButton() {
  const [added, setAdded] = useState(() => readNumber('grayscaleAdded') === 1);
  const [steps, setSteps] = useState(false);
  const remember = (on: boolean) => {
    setAdded(on);
    try {
      save('grayscaleAdded', on ? 1 : 0);
    } catch {
      // Asked again next time.
    }
  };
  const open = (url: string) => {
    tap();
    Linking.openURL(url).catch(() => {});
  };

  if (added) {
    return (
      <View style={{ gap: 8 }}>
        <BigButton label="Turn grayscale on or off" onPress={() => open(RUN)} />
        <BigButton quiet label="Add the shortcut again" onPress={() => remember(false)} />
      </View>
    );
  }

  return (
    <View style={{ gap: 10 }}>
      <BigButton
        label="Add the grayscale shortcut"
        onPress={() => {
          open(SHORTCUT_LINK ?? NEW);
          if (!SHORTCUT_LINK) setSteps(true);
        }}
      />
      {steps || !SHORTCUT_LINK ? (
        <View style={styles.steps}>
          <Text style={styles.step}>1. In Shortcuts, search for Set Color Filters and tap it.</Text>
          <Text style={styles.step}>2. Tap “On” and change it to Toggle.</Text>
          <Text style={styles.step}>3. Name the shortcut {SHORTCUT_NAME}, then tap Done.</Text>
        </View>
      ) : null}
      <BigButton quiet label="I’ve added it" onPress={() => remember(true)} />
    </View>
  );
}

const styles = StyleSheet.create({
  steps: { gap: 4, paddingHorizontal: 2 },
  step: { fontSize: 14, lineHeight: 20, color: c.ink2 },
});

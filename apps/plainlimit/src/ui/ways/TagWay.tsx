import { useState } from 'react';
import { StyleSheet, Text, View } from 'react-native';

import { clockLabel } from '@/domain/day';
import { sameTag } from '@/domain/tag';
import { warning } from '@/platform/haptics';
import { TAG_AVAILABLE, scanTag } from '@/platform/tag';
import { BigButton } from '@/ui/kit';
import { TagPicture } from '@/ui/TagPicture';
import { useDay } from '@/ui/useDay';

import { WayHeader } from './parts';
import type { WayScreenProps } from './types';

// A tag as a way to unlock (Pro): the NFC tag paired in Settings, scanned
// (src/domain/tag.ts). The button puts up iOS's own scan sheet; only the
// paired tag counts. Sums are offered in its place only where no tag can be
// read at all. A lost tag is not such a case: the tag is the key, and without
// it more time waits for the recharge.

export function TagWay({ step, title, practice, onDone, onUseDefault }: WayScreenProps) {
  const { settings, accent } = useDay();
  const [busy, setBusy] = useState(false);
  const [said, setSaid] = useState<string | null>(null);
  const [noReader, setNoReader] = useState(!TAG_AVAILABLE);

  const scan = async () => {
    if (busy) return;
    setBusy(true);
    setSaid(null);
    const result = await scanTag('Hold the top of your iPhone against your tag.');
    setBusy(false);
    if ('id' in result) {
      if (sameTag(result.id, settings.tagId)) return onDone();
      warning();
      return setSaid('That’s a different tag. Scan the one you paired.');
    }
    if (result.problem === 'unavailable') return setNoReader(true);
    if (result.problem === 'failed') setSaid('No tag was read. Hold the top of your iPhone against it and try again.');
  };

  if (noReader) {
    return (
      <>
        <WayHeader title="Tags can’t be read here" lead="Scanning a tag needs an iPhone with NFC turned on, and this one can’t use it right now." />
        {onUseDefault ? <BigButton quiet label="Do sums this time" onPress={onUseDefault} /> : null}
      </>
    );
  }

  return (
    <>
      <WayHeader
        title={title}
        lead={practice ? 'Scan the tag you paired, to see that it reads.' : `Go to your tag and scan it. Adds ${step.minutes} minutes now; your battery still refills at ${clockLabel(settings.rechargeMinute)}.`}
      />
      <TagPicture accent={accent} />
      <View style={{ gap: 12 }}>
        <BigButton label={busy ? 'Scanning…' : 'Scan my tag'} disabled={busy} onPress={() => void scan()} />
        {said ? (
          <Text accessibilityLiveRegion="polite" style={styles.said}>
            {said}
          </Text>
        ) : null}
      </View>
    </>
  );
}

const styles = StyleSheet.create({
  said: { fontSize: 15, lineHeight: 21, color: '#F0A08C', textAlign: 'center' },
});

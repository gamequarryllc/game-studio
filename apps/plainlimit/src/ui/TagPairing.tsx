import { useState } from 'react';
import { StyleSheet, Text, View } from 'react-native';

import { pairCheck, tagShort } from '@/domain/tag';
import { success, warning } from '@/platform/haptics';
import { scanTag } from '@/platform/tag';

import { BigButton } from './kit';
import { TagPicture } from './TagPicture';
import { c } from './theme';

// Pairing an NFC tag, on Settings > Earn time (src/domain/tag.ts): what the
// tag is for, the paired one, and the button that reads a new one. A tag is
// read twice before it is kept. One that reads differently the second time (a
// bank card, a transit card) would never open anything again, and is refused
// here, where nothing is lost by it.

const NO_TAG = 'No tag was read. Hold the top of your iPhone against it and try again.';

export function TagPairing({ tagId, locked, accent, onPaired }: { /** The paired tag's number, if there is one. */ tagId?: string; /** The battery is empty: nothing can be paired. */ locked: boolean; accent: string; onPaired: (id: string) => void }) {
  /** The first of the two readings, while the second is waited for. */
  const [first, setFirst] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [said, setSaid] = useState<{ text: string; bad: boolean } | null>(null);

  const scan = async () => {
    if (busy || locked) return;
    setBusy(true);
    const result = await scanTag(first ? 'Once more: hold the same tag against your iPhone.' : 'Hold the top of your iPhone against the tag.');
    setBusy(false);
    if (!('id' in result)) {
      if (result.problem === 'cancelled') return;
      warning();
      return setSaid({ text: result.problem === 'unavailable' ? 'Tags can’t be read on this iPhone right now.' : NO_TAG, bad: true });
    }
    if (first === null) {
      setFirst(result.id);
      return setSaid({ text: 'Tag read. Scan it once more, to check it reads the same every time.', bad: false });
    }
    const check = pairCheck(first, result.id);
    setFirst(null);
    if (check === 'different') {
      warning();
      return setSaid({ text: 'That read differently the second time, as bank and transit cards do, so it can’t be your tag. A plain NFC sticker or card works.', bad: true });
    }
    success();
    setSaid(null);
    onPaired(result.id);
  };

  const label = busy ? 'Scanning…' : first ? 'Scan it again to check' : tagId ? 'Pair a different tag' : 'Scan a tag to pair it';
  return (
    <View style={{ gap: 12 }}>
      <TagPicture accent={accent} k={0.9} />
      <Text style={styles.line}>Put an NFC tag somewhere away from where you use your phone: the hallway, the kitchen. More time then takes a walk to it.</Text>
      <Text style={styles.note}>Any plain NFC sticker or card works. Without the tag, more time waits for the recharge.</Text>
      {tagId ? <Text style={styles.paired}>Paired with the tag ending {tagShort(tagId)}.</Text> : null}
      {said ? (
        <Text accessibilityLiveRegion="polite" style={[styles.line, said.bad ? { color: '#F0A08C' } : { color: c.ink }]}>
          {said.text}
        </Text>
      ) : null}
      <BigButton quiet={Boolean(tagId) && !first} label={label} disabled={busy || locked} onPress={() => void scan()} />
    </View>
  );
}

const styles = StyleSheet.create({
  line: { fontSize: 15, lineHeight: 21, color: c.ink2 },
  note: { fontSize: 14, lineHeight: 19, color: c.ink3 },
  paired: { fontSize: 15, lineHeight: 21, fontWeight: '600', color: c.ink },
});

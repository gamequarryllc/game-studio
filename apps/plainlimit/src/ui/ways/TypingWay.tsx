import { useState } from 'react';
import { StyleSheet, Text, TextInput, View } from 'react-native';

import { clockLabel } from '@/domain/day';
import { makeRandom } from '@/domain/puzzle';
import { onTheWay, pickSentences, sameSentence } from '@/domain/typing';
import { amountWords } from '@/domain/ways';
import { tap } from '@/platform/haptics';
import { c, display } from '@/ui/theme';
import { useDay } from '@/ui/useDay';

import { WayHeader } from './parts';
import type { WayScreenProps } from './types';

// Typing as a way to unlock (Pro): a few plain sentences, typed out word for
// word (src/domain/typing.ts). Like the sums, a sentence goes through by
// itself the moment it is right, so there is no button to find under the
// keyboard. The keyboard is not allowed to finish or correct words, and
// nothing can be pasted in. The screen is kept short: the whole of it has to
// fit above the keyboard on the smallest iPhone.

export function TypingWay({ step, title, practice, onDone }: WayScreenProps) {
  const { settings, accent } = useDay();
  // The sentences are fixed when the screen opens.
  const [sentences] = useState<string[]>(() => pickSentences(step.count, makeRandom(Date.now())));
  const [at, setAt] = useState(0);
  const [typed, setTyped] = useState('');

  const wanted = sentences[Math.min(at, sentences.length - 1)];
  const off = !onTheWay(typed, wanted);
  const type = (text: string) => {
    if (!sameSentence(text, wanted)) return setTyped(text);
    setTyped('');
    if (at + 1 < sentences.length) {
      tap();
      setAt(at + 1);
      return;
    }
    onDone();
  };

  return (
    <>
      <WayHeader
        title={title}
        lead={
          practice
            ? 'Type the sentence, word for word. Capitals and full stops don’t matter.'
            : `${amountWords(step)}, word for word. Adds ${step.minutes} minutes now; your battery still refills at ${clockLabel(settings.rechargeMinute)}.`
        }
      />

      <View style={{ flexDirection: 'row', alignItems: 'center', gap: 10 }}>
        {sentences.length <= 7 ? (
          <View style={{ flexDirection: 'row', gap: 6 }}>
            {sentences.map((_, i) => (
              <View key={i} style={{ width: sentences.length > 5 ? 22 : 34, height: 8, borderRadius: 4, backgroundColor: i < at ? accent : i === at ? c.ink : c.raised }} />
            ))}
          </View>
        ) : (
          <View style={{ width: 150, height: 8, borderRadius: 4, backgroundColor: c.raised, overflow: 'hidden' }}>
            <View style={{ width: `${(at / sentences.length) * 100}%`, height: 8, borderRadius: 4, backgroundColor: accent }} />
          </View>
        )}
        <Text style={styles.count}>
          Sentence {at + 1} of {sentences.length}
        </Text>
      </View>

      <Text nativeID="sentence-to-type" style={styles.sentence}>
        {wanted}
      </Text>

      <View style={{ gap: 8 }}>
        <TextInput
          accessibilityLabel={`Type this: ${wanted}`}
          aria-labelledby="sentence-to-type"
          value={typed}
          onChangeText={type}
          placeholder="Type it here"
          placeholderTextColor={c.ink3}
          multiline
          autoFocus
          autoCorrect={false}
          spellCheck={false}
          autoCapitalize="none"
          autoComplete="off"
          contextMenuHidden
          style={[styles.input, off ? { borderColor: '#F0A08C' } : null]}
        />
        {off ? (
          <Text accessibilityLiveRegion="polite" style={styles.wrong}>
            That’s not the sentence. Check the last word.
          </Text>
        ) : null}
      </View>
    </>
  );
}

const styles = StyleSheet.create({
  count: { fontSize: 14, fontWeight: '600', color: c.ink3 },
  sentence: { fontFamily: display.semi, fontSize: 24, lineHeight: 30, letterSpacing: -0.3, color: c.ink },
  input: { minHeight: 72, borderRadius: 18, borderWidth: 2, borderColor: c.outline, backgroundColor: c.card, color: c.ink, paddingHorizontal: 16, paddingTop: 12, paddingBottom: 12, fontSize: 19, lineHeight: 24, fontWeight: '500', textAlignVertical: 'top' },
  wrong: { fontSize: 15, color: '#F0A08C' },
});

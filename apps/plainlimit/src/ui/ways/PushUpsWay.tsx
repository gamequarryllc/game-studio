import { useCallback, useEffect, useRef, useState } from 'react';
import { AppState, StyleSheet, Text, View } from 'react-native';

import { clockLabel } from '@/domain/day';
import { HINT_WORDS, NO_FACE_MS, countSample, depthOf, hintOf, startCount, type FaceSample, type PushUpCount } from '@/domain/pushUps';
import { amountWords } from '@/domain/ways';
import { tap } from '@/platform/haptics';
import { openPhoneSettings } from '@/platform/notices';
import { askCamera, cameraAccess, type CameraAccess } from '@/platform/pushUps';
import { DEV_TOOLS } from '@/platform/screenTime';
import { FloorPicture } from '@/ui/FloorPicture';
import { BigButton } from '@/ui/kit';
import { c, display } from '@/ui/theme';
import { useDay } from '@/ui/useDay';

import { WayHeader } from './parts';
import { PushUpCamera } from './PushUpCamera';
import type { WayScreenProps } from './types';

// Push-ups as a way to unlock (Pro): the phone flat on the floor under the
// face, and the front camera counts (src/domain/pushUps.ts). The camera is
// asked for here, the first time, with a line on why. Sums are offered in
// their place only when the camera can't do the job: it is turned off, there
// is none, or it finds no face at all for a while (a dark room).

export function PushUpsWay({ step, title, practice, onDone, onUseDefault }: WayScreenProps) {
  const { settings, accent } = useDay();
  const [count, setCount] = useState<PushUpCount>(startCount);
  /** The camera's own clock, at its first reading and its last: how long the face has been out of sight. */
  const [firstAt, setFirstAt] = useState<number | null>(null);
  const [lastAt, setLastAt] = useState(0);
  const [access, setAccess] = useState<CameraAccess>(cameraAccess);

  // Turned on in the iPhone's Settings: seen on coming back.
  useEffect(() => {
    const sub = AppState.addEventListener('change', (state) => {
      if (state === 'active') setAccess(cameraAccess());
    });
    return () => sub.remove();
  }, []);

  // Each reading moves the count on; the last push-up is the end of the work.
  const counted = useRef<PushUpCount>(startCount());
  const over = useRef(false);
  const onFace = useCallback(
    (sample: FaceSample) => {
      setFirstAt((was) => was ?? sample.t);
      setLastAt(sample.t);
      if (over.current) return;
      const was = counted.current;
      const next = countSample(was, sample);
      counted.current = next;
      setCount(next);
      // A small tap for each push-up, felt through the floor.
      if (next.reps > was.reps) tap();
      if (next.reps < step.count) return;
      over.current = true;
      onDone();
    },
    [step.count, onDone],
  );

  const sums = onUseDefault ? <BigButton quiet label="Do sums this time" onPress={onUseDefault} /> : null;

  if (access === 'none' || access === 'denied') {
    return (
      <>
        <WayHeader
          title={access === 'none' ? 'No camera to count with' : 'The camera is off'}
          lead={access === 'none' ? 'Push-ups are counted with the front camera, and this iPhone can’t use it.' : 'Push-ups are counted with the front camera. Turn it on for Plainlimit in Settings.'}
        />
        <View style={{ gap: 12 }}>
          {access === 'denied' ? <BigButton label="Open Settings" onPress={openPhoneSettings} /> : null}
          {sums}
        </View>
      </>
    );
  }

  if (access === 'unasked') {
    return (
      <>
        <WayHeader title={title} lead={`Plainlimit counts ${amountWords(step)} with the front camera. The picture stays on your iPhone and is never saved or sent.`} />
        <FloorPicture accent={accent} />
        <BigButton label="Turn on the camera" onPress={() => void askCamera().then(setAccess)} />
      </>
    );
  }

  const hint = hintOf(count, lastAt);
  // No face found at all for a while since the camera started: the one case where sums are offered while it runs.
  const noFace = count.phase === 'looking' && firstAt !== null && lastAt - firstAt >= NO_FACE_MS;
  const depth = depthOf(count);
  const segments = step.count <= 10;
  return (
    <>
      <WayHeader title={title} lead={`Lay your phone flat on the floor under your face, screen up. Do ${amountWords(step)}.${practice ? '' : ` Your battery still refills at ${clockLabel(settings.rechargeMinute)}.`}`} />

      <View style={styles.middle}>
        <PushUpCamera active onFace={onFace} style={styles.camera} />
        <View style={{ flex: 1, gap: 4 }} accessible accessibilityLabel={`${count.reps} of ${step.count} push-ups. ${HINT_WORDS[hint]}.`} accessibilityLiveRegion="polite">
          <Text numberOfLines={1} adjustsFontSizeToFit style={styles.count}>
            {count.reps}
          </Text>
          <Text style={styles.of}>of {step.count}</Text>
        </View>
        {/* How far down: full at the line that counts. */}
        <View accessibilityElementsHidden importantForAccessibility="no-hide-descendants" aria-hidden style={styles.depth}>
          <View style={{ position: 'absolute', left: 0, right: 0, bottom: 0, height: `${Math.round(depth * 100)}%`, borderRadius: 6, backgroundColor: depth >= 1 ? accent : c.outline }} />
        </View>
      </View>

      {segments ? (
        <View style={{ flexDirection: 'row', gap: 5 }}>
          {Array.from({ length: step.count }, (_, i) => (
            <View key={i} style={{ flex: 1, height: 8, borderRadius: 4, backgroundColor: i < count.reps ? accent : c.raised }} />
          ))}
        </View>
      ) : (
        <View style={{ height: 8, borderRadius: 4, backgroundColor: c.raised, overflow: 'hidden' }}>
          <View style={{ width: `${(count.reps / step.count) * 100}%`, height: 8, borderRadius: 4, backgroundColor: accent }} />
        </View>
      )}

      <View style={{ gap: 8 }}>
        <Text style={[styles.hint, hint === 'lost' ? { color: '#F0A08C' } : hint === 'pushUp' ? { color: accent } : null]}>{HINT_WORDS[hint]}</Text>
        {DEV_TOOLS ? (
          // Test builds: the readings behind the count, for tuning on a phone.
          <Text style={styles.dev}>
            Face {count.size === null ? 'none' : count.size.toFixed(2)} · top {count.top.toFixed(2)} · {count.phase}
          </Text>
        ) : null}
      </View>

      {noFace ? sums : null}
    </>
  );
}

const styles = StyleSheet.create({
  middle: { flexDirection: 'row', alignItems: 'center', gap: 18 },
  camera: { width: 108, height: 144, borderRadius: 24, overflow: 'hidden' },
  count: { fontFamily: display.bold, fontSize: 120, lineHeight: 120, letterSpacing: -5, color: c.ink },
  of: { fontSize: 18, fontWeight: '600', color: c.ink3 },
  depth: { width: 12, height: 144, borderRadius: 6, backgroundColor: c.raised, overflow: 'hidden' },
  hint: { fontFamily: display.semi, fontSize: 28, lineHeight: 32, color: c.ink, textAlign: 'center' },
  dev: { fontSize: 12, lineHeight: 16, color: c.ink3, textAlign: 'center' },
});

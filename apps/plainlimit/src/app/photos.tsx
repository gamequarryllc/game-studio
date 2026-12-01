import { useState } from 'react';
import { Image, Pressable, StyleSheet, Text, View, useWindowDimensions } from 'react-native';

import { PHOTO_MOST, withPhotos } from '@/domain/photos';
import { earnStep } from '@/domain/ways';
import { tap } from '@/platform/haptics';
import { forgetPhoto, photoUri, pickPhotos } from '@/platform/photos';
import { store } from '@/state/store';
import { BigButton, Card, Label, Lead, Page, Title } from '@/ui/kit';
import { PhotoPausePreview } from '@/ui/PhotoPause';
import { c } from '@/ui/theme';
import { useDay } from '@/ui/useDay';

// Settings > Do more > Your photos (src/domain/photos.ts): photos of what
// you'd rather be doing, shown full screen before more time is earned on an
// empty battery. The preview first (how it will look), then the photos, then
// the button to add more, at the foot.

export default function Photos() {
  const { settings } = useDay();
  const photos = settings.photos ?? [];
  const [busy, setBusy] = useState(false);
  const width = Math.min(useWindowDimensions().width, 480);
  const thumb = Math.floor((width - 48 - 32 - 16) / 3);
  const first = earnStep(settings, 0);

  const add = async () => {
    if (busy) return;
    setBusy(true);
    try {
      const added = await pickPhotos(PHOTO_MOST - photos.length);
      if (added.length > 0) store.setPhotos(withPhotos(store.get().doc.settings.photos ?? [], added));
    } finally {
      setBusy(false);
    }
  };
  const remove = (name: string) => {
    tap();
    forgetPhoto(name);
    store.setPhotos((store.get().doc.settings.photos ?? []).filter((p) => p !== name));
  };

  return (
    <Page header top={8}>
      <Title>Your photos</Title>
      <Lead>Shown before you earn more time on an empty battery. Pick what you’d rather be doing.</Lead>

      {photos.length > 0 ? (
        <PhotoPausePreview photo={photos[0]} minutes={first.minutes} width={Math.round(width * 0.62)} />
      ) : (
        <Card style={{ paddingVertical: 22, alignItems: 'center', gap: 6 }}>
          <Text style={styles.emptyTitle}>No photos yet</Text>
          <Text style={[styles.hint, { textAlign: 'center' }]}>A walk outside, the people you love, a book you meant to read.</Text>
        </Card>
      )}

      {photos.length > 0 ? (
        <Card style={{ paddingTop: 14, paddingBottom: 16, gap: 12 }}>
          <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'baseline' }}>
            <Label>{photos.length === 1 ? '1 photo' : `${photos.length} photos`}</Label>
            <Text style={styles.hint}>One each time, in turn</Text>
          </View>
          <View style={styles.grid}>
            {photos.map((name, i) => (
              <View key={name} style={{ width: thumb, height: thumb }}>
                <Image source={{ uri: photoUri(name) }} resizeMode="cover" accessibilityLabel={`Photo ${i + 1}`} style={[styles.thumb, { width: thumb, height: thumb }]} />
                <Pressable accessibilityRole="button" accessibilityLabel={`Remove photo ${i + 1}`} hitSlop={8} onPress={() => remove(name)} style={({ pressed }) => [styles.remove, pressed ? { opacity: 0.7 } : null]}>
                  <Text style={styles.removeText}>×</Text>
                </Pressable>
              </View>
            ))}
          </View>
        </Card>
      ) : null}

      {photos.length < PHOTO_MOST ? <BigButton label={busy ? 'One moment…' : photos.length === 0 ? 'Add photos' : 'Add more'} disabled={busy} onPress={() => void add()} /> : <Text style={styles.hint}>That’s {PHOTO_MOST}, the most. Remove one to add another.</Text>}

      <Text style={styles.foot}>Your photos stay on your iPhone and are never sent anywhere.</Text>
    </Page>
  );
}

const styles = StyleSheet.create({
  emptyTitle: { fontSize: 17, fontWeight: '600', color: c.ink },
  hint: { fontSize: 14, lineHeight: 19, color: c.ink3 },
  grid: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  thumb: { borderRadius: 14, backgroundColor: c.raised },
  remove: { position: 'absolute', top: 6, right: 6, width: 26, height: 26, borderRadius: 13, backgroundColor: 'rgba(0,0,0,0.65)', alignItems: 'center', justifyContent: 'center' },
  removeText: { color: '#FFFFFF', fontSize: 18, lineHeight: 20, fontWeight: '600' },
  foot: { fontSize: 14, lineHeight: 20, color: c.ink3, paddingHorizontal: 2 },
});

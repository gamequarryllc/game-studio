import { useState } from 'react';
import { Image, StyleSheet, View, type StyleProp, type ViewStyle } from 'react-native';

import type { Destination } from '@/domain/types';
import { usePhoto } from '@/state/photos';

import { Cover } from './Cover';

/** A place's real photo when the photo job found one, over its drawn cover, which shows until (or unless) the photo loads. */
export function PlaceImage({ destination, style }: { destination: Destination; style?: StyleProp<ViewStyle> }) {
  const photo = usePhoto(destination.id);
  const [failed, setFailed] = useState<string | null>(null);
  const show = photo && failed !== photo.url;
  return (
    <View style={style}>
      <Cover destination={destination} style={StyleSheet.absoluteFill} />
      {show ? (
        <Image
          source={{ uri: photo.url }}
          style={StyleSheet.absoluteFill}
          resizeMode="cover"
          accessibilityLabel={photo.alt || undefined}
          onError={() => setFailed(photo.url)}
        />
      ) : null}
    </View>
  );
}

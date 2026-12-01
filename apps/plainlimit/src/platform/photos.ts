/**
 * The person's own photos (src/domain/photos.ts), kept in the app's own
 * folder on the phone. Picked in Apple's photo picker, which needs no access
 * to the whole library; each pick is copied in, so a photo deleted from the
 * library later still shows. Nothing leaves the phone.
 *
 * In the web preview the picker hands back the picked file written out as a
 * data link, far too long to save; a short link to it is kept instead, which
 * lasts as long as the page.
 */

import { Directory, File, Paths } from 'expo-file-system';
import * as ImagePicker from 'expo-image-picker';
import { Platform } from 'react-native';

const NATIVE = Platform.OS !== 'web';
const FOLDER = 'own-photos';

function folder(): Directory {
  return new Directory(Paths.document, FOLDER);
}

/** Opens Apple's photo picker for up to `most` photos and keeps the ones picked. Their names, in order; none if cancelled. */
export async function pickPhotos(most: number): Promise<string[]> {
  if (most <= 0) return [];
  const result = await ImagePicker.launchImageLibraryAsync({ mediaTypes: ['images'], allowsMultipleSelection: most > 1, selectionLimit: most, quality: 0.85 });
  if (result.canceled || !result.assets?.length) return [];
  const assets = result.assets.slice(0, most);
  if (!NATIVE) return Promise.all(assets.map((a) => pageLink(a.uri)));
  const dir = folder();
  if (!dir.exists) dir.create({ intermediates: true, idempotent: true });
  const names: string[] = [];
  for (const [i, asset] of assets.entries()) {
    try {
      const name = `photo-${Date.now()}-${i}.${(asset.uri.split('.').pop() ?? 'jpg').toLowerCase().slice(0, 4)}`;
      await new File(asset.uri).copy(new File(dir, name));
      names.push(name);
    } catch {
      // A photo that can't be copied is left out.
    }
  }
  return names;
}

/** The web preview's short link to a picked file. */
async function pageLink(uri: string): Promise<string> {
  if (!uri.startsWith('data:')) return uri;
  try {
    return URL.createObjectURL(await (await fetch(uri)).blob());
  } catch {
    return uri;
  }
}

/** Where a kept photo is, for an Image. */
export function photoUri(name: string): string {
  if (!NATIVE || name.includes('://') || name.startsWith('data:') || name.startsWith('blob:')) return name;
  return new File(folder(), name).uri;
}

/** Takes a kept photo off the phone. */
export function forgetPhoto(name: string): void {
  if (!NATIVE || name.includes('/')) return;
  try {
    const file = new File(folder(), name);
    if (file.exists) file.delete();
  } catch {
    // Left in the app's folder; it is no longer shown.
  }
}

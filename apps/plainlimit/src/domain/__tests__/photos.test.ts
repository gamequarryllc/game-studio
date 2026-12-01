import { PHOTO_MOST, photoFor, photoWords, repairPhotos, withPhotos } from '../photos';

// The person's own photos, shown before more time is earned on an empty battery.

describe('your photos', () => {
  it('keeps names only, each once, at most six', () => {
    expect(repairPhotos('a.jpg')).toEqual([]);
    expect(repairPhotos(['a.jpg', 'a.jpg', 3, '', 'b.jpg'])).toEqual(['a.jpg', 'b.jpg']);
    expect(repairPhotos(Array.from({ length: 9 }, (_, i) => `${i}.jpg`))).toHaveLength(PHOTO_MOST);
  });

  it('adds new photos at the end while there is room', () => {
    expect(withPhotos(['a.jpg'], ['b.jpg', 'a.jpg'])).toEqual(['a.jpg', 'b.jpg']);
    expect(withPhotos(['1', '2', '3', '4', '5'], ['6', '7'])).toEqual(['1', '2', '3', '4', '5', '6']);
  });

  it('shows one each time, in turn', () => {
    const photos = ['a', 'b', 'c'];
    expect([0, 1, 2, 3, 4].map((t) => photoFor(photos, t))).toEqual(['a', 'b', 'c', 'a', 'b']);
    expect(photoFor(photos, -1)).toBe('c');
    expect(photoFor([], 2)).toBeNull();
  });

  it('asks the question over the photo', () => {
    expect(photoWords(15)).toEqual({ title: 'Do you really need it?', line: 'This could be your next 15 minutes.' });
  });
});

import { parsePhotos } from '../photos';

const good = { url: 'https://images.example/a.jpg', source: 'Unsplash', author: 'A', authorUrl: 'https://x', page: 'https://p', alt: '' };

describe('photo list', () => {
  it('keeps only well-formed https photos', () => {
    const out = parsePhotos({
      places: {
        miami: { photos: [good, { ...good, url: 'http://insecure' }, { ...good, source: 'Elsewhere' }, null] },
        destin: { photos: [] },
      },
    });
    expect(out).toEqual({ miami: [good] });
  });

  it('survives a broken file', () => {
    expect(parsePhotos(null)).toEqual({});
    expect(parsePhotos({ places: 3 })).toEqual({});
  });
});

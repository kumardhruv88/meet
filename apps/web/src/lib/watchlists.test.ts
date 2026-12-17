import { describe, expect, it } from 'vitest';
import { byVotes, itemName, itemThumb, progressLabel, type ListItem } from './watchlists';

const base: ListItem = {
  id: 'a',
  status: 'want',
  rating: null,
  note: '',
  progress: {},
  position: 1,
  addedAt: 1,
  watchedAt: null,
  addedById: null,
  score: 0,
  myVote: 0,
  title: null,
  url: null,
  mediaId: null,
  label: null,
};

describe('watchlist helpers', () => {
  it('names items by title, label, link host or media id', () => {
    const title = {
      ...base.title,
      key: 'movie-1',
      type: 'movie',
      name: 'Heat',
    } as ListItem['title'];
    expect(itemName({ ...base, title })).toBe('Heat');
    expect(itemName({ ...base, label: 'Trailer' })).toBe('Trailer');
    expect(itemName({ ...base, url: 'https://www.example.com/v.mp4' })).toBe('example.com');
    expect(itemName({ ...base, url: 'not a url' })).toBe('not a url');
    expect(itemName({ ...base, mediaId: 'yt:abc' })).toBe('yt:abc');
    expect(itemName(base)).toBe('');
  });

  it('thumbnails YouTube items only', () => {
    expect(itemThumb({ ...base, mediaId: 'yt:dQw4w9WgXcQ' })).toBe(
      'https://i.ytimg.com/vi/dQw4w9WgXcQ/hqdefault.jpg',
    );
    expect(itemThumb({ ...base, mediaId: 'url:xyz' })).toBeNull();
    expect(itemThumb(base)).toBeNull();
  });

  it('orders room lists by votes, then by who asked first', () => {
    const items = [
      { ...base, id: 'late', score: 1, addedAt: 3 },
      { ...base, id: 'top', score: 3, addedAt: 2 },
      { ...base, id: 'early', score: 1, addedAt: 1 },
    ];
    expect(byVotes(items).map((i) => i.id)).toEqual(['top', 'early', 'late']);
  });

  it('formats progress', () => {
    expect(progressLabel(65)).toBe('1:05');
    expect(progressLabel(3723)).toBe('1:02:03');
    expect(progressLabel(-4)).toBe('0:00');
  });
});

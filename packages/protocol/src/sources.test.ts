import { describe, expect, it } from 'vitest';
import { parseSource, youtubeIdOf } from './sources.js';

describe('parseSource', () => {
  it.each([
    ['https://www.youtube.com/watch?v=dQw4w9WgXcQ', 0],
    ['youtube.com/watch?v=dQw4w9WgXcQ&t=90', 90],
    ['https://youtu.be/dQw4w9WgXcQ?t=1m30s', 90],
    ['https://m.youtube.com/shorts/dQw4w9WgXcQ', 0],
    ['https://www.youtube.com/embed/dQw4w9WgXcQ?start=12', 12],
    ['https://music.youtube.com/watch?v=dQw4w9WgXcQ', 0],
    ['https://www.youtube.com/live/dQw4w9WgXcQ', 0],
  ])('reads YouTube link %s', (url, start) => {
    expect(parseSource(url)).toEqual({
      kind: 'youtube',
      mediaId: 'yt:dQw4w9WgXcQ',
      videoId: 'dQw4w9WgXcQ',
      start,
    });
  });

  it('points paid streaming sites to Cinema share and rejects the rest', () => {
    expect(parseSource('https://www.netflix.com/watch/81234567')).toEqual({
      kind: 'share',
      site: 'Netflix',
    });
    expect(parseSource('hotstar.com/in/movies/x')).toEqual({ kind: 'share', site: 'JioHotstar' });
    for (const bad of [
      '',
      'not a url',
      'javascript:alert(1)',
      'https://youtube.com/watch?v=short',
      'https://example.com',
    ])
      expect(parseSource(bad).kind).toBe('unknown');
  });

  it('extracts YouTube ids from media ids', () => {
    expect(youtubeIdOf('yt:dQw4w9WgXcQ')).toBe('dQw4w9WgXcQ');
    expect(youtubeIdOf('url:abc')).toBeNull();
    expect(youtubeIdOf(null)).toBeNull();
  });
});

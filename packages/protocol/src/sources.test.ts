import { describe, expect, it } from 'vitest';
import {
  parseSource,
  streamingServiceIn,
  syncSiteOf,
  syncTargetOf,
  youtubeIdOf,
} from './sources.js';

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

  it('reads direct media links with a stable id', () => {
    const mp4 = parseSource('https://cdn.example.com/films/Big_Buck-Bunny.mp4#t=3');
    expect(mp4).toMatchObject({
      kind: 'direct',
      src: 'https://cdn.example.com/films/Big_Buck-Bunny.mp4',
      format: 'file',
      name: 'Big Buck Bunny',
    });
    expect(parseSource('https://cdn.example.com/films/Big_Buck-Bunny.mp4')).toEqual(mp4);
    expect(parseSource('https://live.example.com/a/index.m3u8')).toMatchObject({ format: 'hls' });
    expect(parseSource('http://cdn.example.com/a.mp4')).toEqual({ kind: 'unknown' });
  });

  it('names the synced title behind streaming pages', () => {
    expect(syncTargetOf('https://www.hotstar.com/in/shows/x/1260012345/watch')?.mediaId).toBe(
      'hotstar:1260012345',
    );
    expect(syncTargetOf('https://www.primevideo.com/detail/0ABCDEF.12/ref=x')?.mediaId).toBe(
      'prime:0ABCDEF.12',
    );
    expect(syncTargetOf('https://www.youtube.com/watch?v=dQw4w9WgXcQ&t=4')?.watchUrl).toBe(
      'https://www.youtube.com/watch?v=dQw4w9WgXcQ',
    );
    expect(syncTargetOf('https://www.netflix.com/browse')).toBeNull();
    expect(syncTargetOf('http://www.netflix.com/watch/1234567')).toBeNull();
    expect(syncSiteOf('netflix:81234567')?.name).toBe('Netflix');
    expect(syncSiteOf('yt:dQw4w9WgXcQ')).toBeNull();
  });

  it('points paid streaming sites to Cinema share and rejects the rest', () => {
    expect(parseSource('https://www.netflix.com/watch/81234567?trackId=1')).toEqual({
      kind: 'share',
      site: 'Netflix',
      sync: {
        site: 'netflix',
        mediaId: 'netflix:81234567',
        watchUrl: 'https://www.netflix.com/watch/81234567',
      },
    });
    expect(parseSource('hotstar.com/in/movies/x')).toEqual({
      kind: 'share',
      site: 'JioHotstar',
      sync: null,
    });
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

describe('streamingServiceIn', () => {
  it('spots streaming services in capture labels and lets games through', () => {
    expect(streamingServiceIn('Stranger Things | Netflix - Google Chrome')).toBe('Netflix');
    expect(streamingServiceIn('https://www.primevideo.com/detail/x')).toBe('Prime Video');
    expect(streamingServiceIn('Disney+ Hotstar')).toBe('JioHotstar');
    expect(streamingServiceIn('Watch on Disney+')).toBe('Disney+');
    expect(streamingServiceIn('Valorant')).toBeNull();
    expect(streamingServiceIn('Maximum Overdrive.mp4')).toBeNull();
    expect(streamingServiceIn(undefined)).toBeNull();
    expect(streamingServiceIn(null)).toBeNull();
  });
});

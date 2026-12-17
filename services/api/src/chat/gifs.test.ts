import { describe, expect, it, vi } from 'vitest';
import { memoryStore } from '../kv.js';
import { GifService } from './gifs.js';

const media = (url: string) => ({ url, dims: [200, 100] as [number, number] });
type Input = string | URL | Request;
const href = (input: Input) => (input instanceof Request ? input.url : input.toString());
const tenor = (results: object[], next?: string) =>
  Promise.resolve(new Response(JSON.stringify({ results, next })));

describe('GifService', () => {
  it('is disabled without a key', async () => {
    const gifs = new GifService(undefined, memoryStore());
    expect(gifs.enabled).toBe(false);
    await expect(gifs.search('cat')).rejects.toThrow('not configured');
  });

  it('keeps only well-formed Tenor results, rated, and caches pages', async () => {
    const fetchFn = vi.fn((_input: Input) =>
      tenor(
        [
          {
            id: '123',
            content_description: 'cat',
            media_formats: {
              gif: media('https://media.tenor.com/a.gif'),
              tinygif: media('https://media.tenor.com/a-tiny.gif'),
            },
          },
          { id: '456', media_formats: { gif: media('https://evil.example/x.gif') } },
          { id: 'abc', media_formats: { gif: media('https://media.tenor.com/b.gif') } },
          { id: '789', media_formats: { gif: media('http://media.tenor.com/c.gif') } },
        ],
        'next-1',
      ),
    );
    const gifs = new GifService('key', memoryStore(), fetchFn);
    const page = await gifs.search('  Cat ');
    expect(page).toEqual({
      results: [
        {
          id: '123',
          url: 'https://media.tenor.com/a.gif',
          preview: 'https://media.tenor.com/a-tiny.gif',
          width: 200,
          height: 100,
          description: 'cat',
        },
      ],
      next: 'next-1',
    });
    const called = new URL(href(fetchFn.mock.calls[0]?.[0] ?? ''));
    expect(called.pathname).toBe('/v2/search');
    expect(called.searchParams.get('q')).toBe('cat');
    expect(called.searchParams.get('contentfilter')).toBe('medium');
    await gifs.search('cat');
    expect(fetchFn).toHaveBeenCalledOnce();
  });

  it('looks GIFs up by id, and featured ones for an empty query', async () => {
    const fetchFn = vi.fn((input: Input) =>
      href(input).includes('/posts')
        ? tenor([{ id: '1', media_formats: { gif: media('https://media.tenor.com/1.gif') } }])
        : tenor([]),
    );
    const gifs = new GifService('key', memoryStore(), fetchFn);
    expect(await gifs.byId('1')).toMatchObject({
      id: '1',
      preview: 'https://media.tenor.com/1.gif',
    });
    expect((await gifs.search('')).results).toEqual([]);
    expect(href(fetchFn.mock.calls[1]?.[0] ?? '')).toContain('/featured');

    const failing = new GifService('key', memoryStore(), () =>
      Promise.resolve(new Response('', { status: 500 })),
    );
    await expect(failing.byId('2')).rejects.toThrow('500');
  });
});

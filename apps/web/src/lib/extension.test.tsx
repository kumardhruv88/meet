import { act, renderHook, waitFor } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { canShareAudio } from './cinema';
import { useExtension, useExtensionLink } from './extension';
import { formatTime } from './youtube';

/** Messages the page posted to the extension bridge. */
function capturePosts() {
  const posts: Record<string, unknown>[] = [];
  const spy = vi.spyOn(window, 'postMessage').mockImplementation((data: unknown) => {
    posts.push(data as Record<string, unknown>);
  });
  return {
    posts,
    restore: () => {
      spy.mockRestore();
    },
  };
}

function fromExtension(data: Record<string, unknown>) {
  act(() => {
    window.dispatchEvent(
      new MessageEvent('message', { data: { source: 'watchalong-ext', ...data }, source: window }),
    );
  });
}

describe('extension link', () => {
  it('hands the extension a ticket, answers its reconnects and says goodbye', async () => {
    const { posts, restore } = capturePosts();
    const { result } = renderHook(() => useExtension());
    expect(result.current).toBeNull();
    fromExtension({ type: 'ready', version: '0.1.0' });
    expect(result.current).toBe('0.1.0');

    let n = 0;
    const getTicket = vi.fn(() =>
      Promise.resolve({ url: 'ws://x/v1/ws', ticket: `t${String(++n)}` }),
    );
    const link = renderHook(() => {
      useExtensionLink({ slug: 'abc-defg-hij', title: 'Movie night', me: 'u1', getTicket });
    });
    await waitFor(() => {
      expect(posts.find((p) => p.type === 'connect')).toMatchObject({
        room: { slug: 'abc-defg-hij', title: 'Movie night' },
        me: 'u1',
        ticket: { ticket: 't1' },
      });
    });

    fromExtension({ type: 'need-ticket', id: 'r1', slug: 'other-room' });
    fromExtension({ type: 'need-ticket', id: 'r2', slug: 'abc-defg-hij' });
    await waitFor(() => {
      expect(posts.find((p) => p.type === 'ticket')).toMatchObject({
        id: 'r2',
        ticket: { ticket: 't2' },
      });
    });
    expect(posts.some((p) => p.id === 'r1')).toBe(false);

    getTicket.mockRejectedValueOnce(new Error('offline'));
    fromExtension({ type: 'need-ticket', id: 'r3', slug: 'abc-defg-hij' });
    await waitFor(() => {
      expect(posts.find((p) => p.id === 'r3')).toMatchObject({ ticket: null });
    });

    link.unmount();
    expect(posts.at(-1)).toMatchObject({ type: 'disconnect' });
    restore();
  });
});

describe('player helpers', () => {
  it('formats media time', () => {
    expect(formatTime(75)).toBe('1:15');
    expect(formatTime(3725)).toBe('1:02:05');
    expect(formatTime(-3)).toBe('0:00');
  });

  it('knows where tab audio can be shared', () => {
    const ua = vi.spyOn(navigator, 'userAgent', 'get');
    ua.mockReturnValue('Mozilla/5.0 (Windows NT 10.0) Chrome/130.0 Safari/537.36');
    expect(canShareAudio()).toBe(true);
    ua.mockReturnValue('Mozilla/5.0 (iPhone) Version/18 Mobile Safari/604.1');
    expect(canShareAudio()).toBe(false);
    ua.mockRestore();
  });
});

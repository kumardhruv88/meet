import { act, render } from '@testing-library/react';
import { NextIntlClientProvider } from 'next-intl';
import { describe, expect, it } from 'vitest';
import messages from '../../messages/en.json';
import { ChatBody } from '../components/call/chat-body';
import { mentionsOf, parseChat, parseTimestamp } from './chat-format';

describe('parseChat', () => {
  it('parses code, bold, italic, spoilers, mentions, times and line breaks', () => {
    expect(parseChat('**hi** *there* `x*y*` ||ends|| @Priya at 1:02:13\nok')).toEqual([
      { type: 'bold', children: [{ type: 'text', text: 'hi' }] },
      { type: 'text', text: ' ' },
      { type: 'italic', children: [{ type: 'text', text: 'there' }] },
      { type: 'text', text: ' ' },
      { type: 'code', text: 'x*y*' },
      { type: 'text', text: ' ' },
      { type: 'spoiler', children: [{ type: 'text', text: 'ends' }] },
      { type: 'text', text: ' ' },
      { type: 'mention', username: 'priya' },
      { type: 'text', text: ' at ' },
      { type: 'time', seconds: 3733, text: '1:02:13' },
      { type: 'break' },
      { type: 'text', text: 'ok' },
    ]);
  });

  it('links http(s) only and leaves sentence punctuation outside', () => {
    expect(parseChat('see https://ex.com/a?b=1).')).toEqual([
      { type: 'text', text: 'see ' },
      { type: 'link', href: 'https://ex.com/a?b=1', text: 'https://ex.com/a?b=1' },
      { type: 'text', text: ').' },
    ]);
    expect(parseChat('javascript:alert(1)')).toEqual([
      { type: 'text', text: 'javascript:alert(1)' },
    ]);
  });

  it('reads timestamps and collects mentions', () => {
    expect(parseTimestamp('2:30')).toBe(150);
    expect(parseTimestamp('1:75:00')).toBeNull();
    expect(mentionsOf(parseChat('||@asha|| and **@ravi**'))).toEqual(['asha', 'ravi']);
  });
});

const XSS = [
  '<img src=x onerror="window.__pwned=1">',
  '<script>window.__pwned=1</script>',
  '[x](javascript:alert(1)) <a href="javascript:alert(1)">y</a>',
  '**<svg onload=alert(1)>**',
  '||<iframe src="https://evil.example"></iframe>||',
  'https://ex.com/"><script>alert(1)</script>',
];

describe('ChatBody', () => {
  it('renders hostile payloads as inert text', () => {
    for (const payload of XSS) {
      const { container, unmount } = render(
        <NextIntlClientProvider locale="en" messages={messages}>
          <ChatBody nodes={parseChat(payload)} />
        </NextIntlClientProvider>,
      );
      expect(container.querySelector('script, img, svg, iframe')).toBeNull();
      for (const a of container.querySelectorAll('a')) {
        expect(a.getAttribute('href')).toMatch(/^https?:/);
        expect(a.getAttribute('rel')).toContain('noopener');
      }
      unmount();
    }
    expect((window as { __pwned?: number }).__pwned).toBeUndefined();
  });

  it('hides spoilers as plain text until revealed', () => {
    const { getByRole, container } = render(
      <NextIntlClientProvider locale="en" messages={messages}>
        <ChatBody nodes={parseChat('||the end https://ex.com||')} />
      </NextIntlClientProvider>,
    );
    expect(container.querySelector('a')).toBeNull();
    act(() => {
      getByRole('button', { name: /spoiler/i }).click();
    });
    expect(container.querySelector('a')?.getAttribute('href')).toBe('https://ex.com/');
  });
});

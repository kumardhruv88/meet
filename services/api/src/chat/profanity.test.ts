import { describe, expect, it } from 'vitest';
import { isProfane, maskProfanity } from './profanity.js';

describe('profanity filter', () => {
  it.each([
    'fuck',
    'FUCK',
    'fuuuuck',
    'fucking',
    'f.u.c.k',
    'sh1t',
    'b!tch',
    '$hit',
    'a$$hole',
    'chutiya',
    'chuttiyaaa',
    'bhenchod',
    'मादरचोद',
    'हरामी',
  ])('catches %s', (word) => {
    expect(isProfane(word)).toBe(true);
  });

  it.each(['class', 'assess', 'Scunthorpe', 'cocktail', 'shitake', 'as', 'hello', 'a', 'नमस्ते'])(
    'leaves %s alone',
    (word) => {
      expect(isProfane(word)).toBe(false);
    },
  );

  it('masks words in place and keeps punctuation and spacing', () => {
    expect(maskProfanity('what the fuck!! are you a chutiya?')).toBe(
      'what the f***!! are you a c******?',
    );
    expect(maskProfanity('  (shit)\nnice  ')).toBe('  (s***)\nnice  ');
    expect(maskProfanity('a classic assessment')).toBe('a classic assessment');
  });

  it('never changes the length of the text, and masking twice changes nothing', () => {
    for (const text of [
      '',
      ' ',
      'fuck fuck',
      'ok... sh1t!?',
      'मादरचोद है',
      '@@@ $$$ !!!',
      '🔥 bitch 🔥',
    ]) {
      const masked = maskProfanity(text);
      expect(Array.from(masked).length).toBe(Array.from(text).length);
      expect(maskProfanity(masked)).toBe(masked);
    }
  });
});

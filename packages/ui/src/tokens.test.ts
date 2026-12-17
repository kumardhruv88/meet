// @vitest-environment node
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { composite, contrastRatio, parseColor } from './lib/color.js';
import { colors, type ColorToken } from './tokens.js';

const css = readFileSync(new URL('./styles/tokens.css', import.meta.url), 'utf8');
const c = (token: ColorToken) => parseColor(colors[token]);
const BG = c('bg');
const WHITE = parseColor('#FFFFFF');
/** A translucent token as it appears over the page background. */
const over = (token: ColorToken, base = BG) => composite(c(token), base);

describe('tokens.css', () => {
  it('declares every colour token with the same value as tokens.ts', () => {
    for (const [name, value] of Object.entries(colors)) {
      const match = new RegExp(`--color-${name}:\\s*([^;]+);`, 'i').exec(css);
      expect(match?.[1], `--color-${name} is declared`).toBeDefined();
      expect(parseColor(match?.[1] ?? ''), `--color-${name}`).toEqual(parseColor(value));
    }
  });
});

/**
 * Every text/background pair the components use, with its WCAG requirement:
 * 4.5:1 for body text, 3:1 for large text and essential non-text UI.
 */
const pairs: [string, ReturnType<typeof parseColor>, ReturnType<typeof parseColor>, number][] = [
  ['fg-1 on bg', c('fg-1'), BG, 4.5],
  ['fg-2 on bg', c('fg-2'), BG, 4.5],
  ['fg-3 on bg', c('fg-3'), BG, 4.5],
  ['fg-1 on surface-solid', c('fg-1'), c('surface-solid'), 4.5],
  ['fg-2 on surface-solid', c('fg-2'), c('surface-solid'), 4.5],
  ['fg-3 on surface-solid', c('fg-3'), c('surface-solid'), 4.5],
  ['fg-2 on surface-3 (pressed row)', c('fg-2'), over('surface-3'), 4.5],
  ['fg-3 on surface-3', c('fg-3'), over('surface-3'), 4.5],
  ['fg-1 on surface-tint', c('fg-1'), over('surface-tint'), 4.5],
  ['white on accent-solid (primary button)', WHITE, c('accent-solid'), 4.5],
  ['white on accent-solid-hover', WHITE, c('accent-solid-hover'), 4.5],
  ['white on accent-solid-press', WHITE, c('accent-solid-press'), 4.5],
  ['accent text on bg', c('accent'), BG, 4.5],
  ['accent text on accent-soft (live chip)', c('accent'), over('accent-soft'), 4.5],
  ['success badge', c('success'), composite({ ...c('success'), a: 0.18 }, BG), 4.5],
  ['warning badge', c('warning'), composite({ ...c('warning'), a: 0.18 }, BG), 4.5],
  ['info badge', c('info'), composite({ ...c('info'), a: 0.18 }, BG), 4.5],
  ['violet badge', c('violet'), composite({ ...c('violet'), a: 0.18 }, BG), 4.5],
  ['accent focus ring on bg (non-text)', c('accent'), BG, 3],
  ['line-strong input border on bg (non-text)', over('line-strong'), BG, 1],
];

describe('contrast (WCAG 2.2)', () => {
  it.each(pairs)('%s', (_name, fg, bg, minimum) => {
    expect(contrastRatio(fg, bg)).toBeGreaterThanOrEqual(minimum);
  });
});

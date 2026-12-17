import { describe, expect, it } from 'vitest';
import { composite, contrastRatio, parseColor, relativeLuminance } from './color.js';

describe('parseColor', () => {
  it('parses hex and rgb() with alpha', () => {
    expect(parseColor('#FF4545')).toEqual({ r: 255, g: 69, b: 69, a: 1 });
    expect(parseColor('rgb(255 255 255 / 0.04)')).toEqual({ r: 255, g: 255, b: 255, a: 0.04 });
    expect(parseColor('rgb(1 2 3)')).toEqual({ r: 1, g: 2, b: 3, a: 1 });
    expect(parseColor(' rgb(10 20 30 / .5) ')).toEqual({ r: 10, g: 20, b: 30, a: 0.5 });
  });

  it.each(['red', '#fff', 'rgb(1,2,3)', 'rgb(1 2 3 / 2)', 'hsl(0 0% 0%)'])(
    'rejects %j',
    (value) => {
      expect(() => parseColor(value)).toThrow(SyntaxError);
    },
  );

  it('rejects channels above 255', () => {
    expect(() => parseColor('rgb(256 0 0)')).toThrow(RangeError);
  });
});

describe('contrast maths', () => {
  const black = parseColor('#000000');
  const white = parseColor('#FFFFFF');

  it('matches the WCAG reference values', () => {
    expect(relativeLuminance(black)).toBe(0);
    expect(relativeLuminance(white)).toBeCloseTo(1);
    expect(contrastRatio(black, white)).toBeCloseTo(21);
    expect(contrastRatio(white, black)).toBeCloseTo(21);
    // #767676 on white is the classic 4.54:1 boundary colour.
    expect(contrastRatio(parseColor('#767676'), white)).toBeCloseTo(4.54, 2);
  });

  it('composites translucent colours over a backdrop', () => {
    expect(composite({ r: 255, g: 255, b: 255, a: 0.5 }, black)).toEqual({
      r: 128,
      g: 128,
      b: 128,
      a: 1,
    });
    expect(composite({ r: 10, g: 20, b: 30, a: 1 }, white)).toEqual({ r: 10, g: 20, b: 30, a: 1 });
    expect(composite({ r: 10, g: 20, b: 30, a: 0 }, white)).toEqual(white);
  });
});

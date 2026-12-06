import { describe, expect, it } from 'vitest';
import {
  BLACK,
  WHITE,
  contrastRatio,
  hexToRgb,
  linearToSrgb,
  parseCssColor,
  relativeLuminance,
  rgbToHex,
  srgbToLinear,
} from './color';

describe('hex', () => {
  it('parses short and long forms', () => {
    expect(hexToRgb('#fff')).toEqual(WHITE);
    expect(hexToRgb('#1a2B3c')).toEqual({ r: 0x1a, g: 0x2b, b: 0x3c });
  });
  it('rejects junk', () => {
    expect(hexToRgb('#12345')).toBeNull();
    expect(hexToRgb('red')).toBeNull();
  });
  it('round-trips', () => {
    expect(rgbToHex(hexToRgb('#a1b2c3')!)).toBe('#a1b2c3');
  });
});

describe('parseCssColor', () => {
  it('reads computed-style formats', () => {
    expect(parseCssColor('rgb(255, 255, 255)')).toEqual({ ...WHITE, a: 1 });
    expect(parseCssColor('rgba(0, 0, 0, 0)')).toEqual({ ...BLACK, a: 0 });
    expect(parseCssColor('rgb(10 20 30 / 50%)')).toEqual({ r: 10, g: 20, b: 30, a: 0.5 });
    expect(parseCssColor('transparent')?.a).toBe(0);
  });
  it('returns null for formats it does not know', () => {
    expect(parseCssColor('color(srgb 1 0 0)')).toBeNull();
    expect(parseCssColor('rgb(1, 2)')).toBeNull();
  });
});

describe('luminance and contrast', () => {
  it('black on white is 21:1', () => {
    expect(contrastRatio(BLACK, WHITE)).toBeCloseTo(21, 5);
  });
  it('same color is 1:1', () => {
    expect(contrastRatio(WHITE, WHITE)).toBe(1);
  });
  it('white and black luminance are 1 and 0', () => {
    expect(relativeLuminance(WHITE)).toBeCloseTo(1, 6);
    expect(relativeLuminance(BLACK)).toBe(0);
  });
  it('linear/sRGB conversions round-trip', () => {
    for (const v of [0, 0.002, 0.04, 0.2, 0.5, 0.9, 1]) {
      expect(linearToSrgb(srgbToLinear(v))).toBeCloseTo(v, 9);
    }
  });
});

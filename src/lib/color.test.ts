import { describe, expect, it } from 'vitest';
import {
  BLACK,
  INK,
  WHITE,
  contrastRatio,
  deltaE2000,
  inGamut,
  labToHex,
  labToLch,
  lchToLab,
  lchToRgb,
  rgbToLab,
  rgbToLch,
  readableText,
  toGamut,
  type Lab,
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

describe('Lab and LCh', () => {
  it('white is L 100, a 0, b 0', () => {
    const w = rgbToLab(WHITE);
    expect(w.L).toBeCloseTo(100, 2);
    expect(w.a).toBeCloseTo(0, 2);
    expect(w.b).toBeCloseTo(0, 2);
  });
  it('pure red matches the published Lab value', () => {
    const red = rgbToLab({ r: 255, g: 0, b: 0 });
    expect(red.L).toBeCloseTo(53.24, 1);
    expect(red.a).toBeCloseTo(80.09, 1);
    expect(red.b).toBeCloseTo(67.2, 1);
  });
  it('RGB -> Lab -> RGB round-trips', () => {
    for (const hex of [
      '#000000',
      '#ffffff',
      '#ff0000',
      '#2f5d50',
      '#e67c73',
      '#123456',
      '#fafaf7',
    ]) {
      expect(labToHex(rgbToLab(hexToRgb(hex)!))).toBe(hex);
    }
  });
  it('Lab -> LCh -> Lab round-trips, hue in 0–360', () => {
    const lab = rgbToLab({ r: 30, g: 90, b: 200 });
    const lch = labToLch(lab);
    expect(lch.h).toBeGreaterThanOrEqual(0);
    expect(lch.h).toBeLessThan(360);
    const back = lchToLab(lch);
    expect(back.a).toBeCloseTo(lab.a, 9);
    expect(back.b).toBeCloseTo(lab.b, 9);
  });
  it('greys have no chroma', () => {
    expect(rgbToLch({ r: 128, g: 128, b: 128 }).C).toBeCloseTo(0, 2);
  });
  it('lchToRgb flags colors outside sRGB', () => {
    expect(inGamut(lchToRgb({ L: 50, C: 20, h: 120 }))).toBe(true);
    expect(inGamut(lchToRgb({ L: 90, C: 130, h: 300 }))).toBe(false);
  });
});

describe('deltaE2000', () => {
  // Reference pairs from Sharma, Wu & Dalal (2005), "The CIEDE2000 color-difference formula".
  const pairs: [Lab, Lab, number][] = [
    [{ L: 50, a: 2.6772, b: -79.7751 }, { L: 50, a: 0, b: -82.7485 }, 2.0425],
    [{ L: 50, a: 3.1571, b: -77.2803 }, { L: 50, a: 0, b: -82.7485 }, 2.8615],
    [{ L: 50, a: 0, b: 0 }, { L: 50, a: -1, b: 2 }, 2.3669],
    [{ L: 50, a: 2.5, b: 0 }, { L: 73, a: 25, b: -18 }, 27.1492],
    [{ L: 60.2574, a: -34.0099, b: 36.2677 }, { L: 60.4626, a: -34.1751, b: 39.4387 }, 1.2644],
    [{ L: 2.0776, a: 0.0795, b: -1.135 }, { L: 0.9033, a: -0.0636, b: -0.5514 }, 0.9082],
  ];
  it.each(pairs)('matches the published value %#', (p, q, expected) => {
    expect(deltaE2000(p, q)).toBeCloseTo(expected, 4);
  });
  it('is symmetric and zero for identical colors', () => {
    const [p, q] = pairs[3];
    expect(deltaE2000(p, q)).toBeCloseTo(deltaE2000(q, p), 10);
    expect(deltaE2000(p, p)).toBe(0);
  });
});

describe('toGamut', () => {
  it('leaves displayable colors alone', () => {
    const c = { L: 50, C: 20, h: 120 };
    expect(toGamut(c)).toEqual(c);
  });
  it('lowers chroma only, until the color fits', () => {
    const out = toGamut({ L: 90, C: 130, h: 300 });
    expect(out.L).toBe(90);
    expect(out.h).toBe(300);
    expect(out.C).toBeLessThan(130);
    expect(inGamut(lchToRgb(out))).toBe(true);
    expect(inGamut(lchToRgb({ ...out, C: out.C + 1 }))).toBe(false);
  });
});

describe('readableText', () => {
  it('white on dark fills, ink on light fills', () => {
    expect(readableText(hexToRgb('#3f51b5')!)).toBe('#ffffff');
    expect(readableText(hexToRgb('#f6bf26')!)).toBe(INK);
    expect(readableText(WHITE)).toBe(INK);
  });
});

import { describe, expect, it } from 'vitest';
import { linearToSrgb, srgbToLinear } from './color';
import { READABILITY, autoReadability, regionStats, type LumGrid } from './readability';

const WHOLE = { x: 0, y: 0, w: 1, h: 1 };

/** A grid of sRGB-encoded brightness values (0–1), stored as linear luminance. */
function grid(width: number, height: number, v: (x: number, y: number) => number): LumGrid {
  const data = new Float32Array(width * height);
  for (let y = 0; y < height; y++)
    for (let x = 0; x < width; x++) data[y * width + x] = srgbToLinear(v(x, y));
  return { width, height, data };
}

const flat = (v: number) => grid(20, 20, () => v);
const checker = (lo: number, hi: number) => grid(20, 20, (x, y) => ((x + y) % 2 ? hi : lo));

const WHITE_LUM = 1;
const DARK_LUM = srgbToLinear(0x1f / 255);

/** Encoded brightness of the worst part of the photo after the veil, as autoReadability models it. */
function veiled(worst: number, surfaceLum: number, dim: number) {
  return worst * (1 - dim) + linearToSrgb(surfaceLum) * dim;
}

describe('regionStats', () => {
  it('flat image has no spread', () => {
    const s = regionStats(flat(0.5), WHOLE);
    expect(s.mean).toBeCloseTo(0.5, 2);
    expect(s.std).toBeCloseTo(0, 3);
    expect(s.p10).toBeCloseTo(0.5, 1);
  });
  it('only counts the requested region', () => {
    const half = grid(20, 20, (x) => (x < 10 ? 0 : 1));
    expect(regionStats(half, { x: 0, y: 0, w: 0.5, h: 1 }).mean).toBeCloseTo(0, 3);
    expect(regionStats(half, { x: 0.5, y: 0, w: 0.5, h: 1 }).mean).toBeCloseTo(1, 3);
  });
  it('skips the excluded area (Frame measures around the time grid, not inside it)', () => {
    // Dark frame around a bright centre.
    const framed = grid(20, 20, (x, y) => (x >= 5 && x < 15 && y >= 5 && y < 15 ? 1 : 0));
    const centre = { x: 0.25, y: 0.25, w: 0.5, h: 0.5 };
    expect(regionStats(framed, WHOLE, centre).mean).toBeCloseTo(0, 3);
    expect(regionStats(framed, centre).mean).toBeCloseTo(1, 3);
  });
  it('does not measure hidden pixels if the exclusion covers the whole visible region', () => {
    expect(regionStats(flat(0.3), WHOLE, WHOLE)).toEqual({
      mean: 0.5,
      p10: 0.5,
      p90: 0.5,
      std: 0,
    });
  });
  it('falls back to the whole image for an empty region', () => {
    expect(regionStats(flat(0.3), { x: 0.5, y: 0.5, w: 0, h: 0 }).mean).toBeCloseTo(0.3, 2);
  });
});

describe('autoReadability', () => {
  it('a bright, smooth photo in light mode needs only the minimum', () => {
    const r = autoReadability(regionStats(flat(0.95), WHOLE), WHITE_LUM, 'light');
    expect(r).toEqual({ dim: READABILITY.minDim, blur: 0 });
  });

  it('a dark photo in light mode gets dimmed far more than a bright one', () => {
    const dark = autoReadability(regionStats(flat(0.15), WHOLE), WHITE_LUM, 'light');
    const bright = autoReadability(regionStats(flat(0.8), WHOLE), WHITE_LUM, 'light');
    expect(dark.dim).toBeGreaterThan(bright.dim + 0.4);
  });

  it('a bright photo in dark mode gets dimmed heavily', () => {
    const r = autoReadability(regionStats(flat(0.9), WHOLE), DARK_LUM, 'dark');
    expect(r.dim).toBeGreaterThan(0.6);
  });

  it('a busy photo gets more blur than a smooth one', () => {
    const busy = autoReadability(regionStats(checker(0.2, 0.9), WHOLE), WHITE_LUM, 'light');
    const smooth = autoReadability(regionStats(flat(0.55), WHOLE), WHITE_LUM, 'light');
    expect(busy.blur).toBeGreaterThan(smooth.blur);
    expect(busy.blur).toBeLessThanOrEqual(READABILITY.maxBlur);
  });

  it.each([0.05, 0.2, 0.35, 0.5, 0.65])(
    'light mode: flat photo at %s reaches readable brightness unless capped',
    (v) => {
      const { dim } = autoReadability(regionStats(flat(v), WHOLE), WHITE_LUM, 'light');
      const target = linearToSrgb(READABILITY.lightMinLum);
      if (dim < READABILITY.maxDim)
        expect(veiled(v, WHITE_LUM, dim)).toBeGreaterThanOrEqual(target - 0.005);
    },
  );

  it.each([0.3, 0.5, 0.7, 0.9, 1])(
    'dark mode: flat photo at %s gets dark enough unless capped',
    (v) => {
      const { dim } = autoReadability(regionStats(flat(v), WHOLE), DARK_LUM, 'dark');
      const target = linearToSrgb(READABILITY.darkMaxLum);
      if (dim < READABILITY.maxDim)
        expect(veiled(v, DARK_LUM, dim)).toBeLessThanOrEqual(target + 0.005);
    },
  );

  it('always stays inside the allowed ranges', () => {
    for (const s of [flat(0), flat(1), checker(0, 1)]) {
      for (const scheme of ['light', 'dark'] as const) {
        const r = autoReadability(regionStats(s, WHOLE), scheme === 'light' ? 1 : DARK_LUM, scheme);
        expect(r.dim).toBeGreaterThanOrEqual(READABILITY.minDim);
        expect(r.dim).toBeLessThanOrEqual(READABILITY.maxDim);
        expect(r.blur).toBeGreaterThanOrEqual(0);
        expect(r.blur).toBeLessThanOrEqual(READABILITY.maxBlur);
      }
    }
  });
});

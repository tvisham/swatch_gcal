/**
 * Auto readability: measure how bright and busy the photo is behind the calendar, then pick the
 * dim (how much of the page's own surface color is laid over the photo) and blur that keep
 * Google's text readable.
 *
 * Brightness is handled in sRGB-encoded values ("V", 0–1) because that is the space CSS blends
 * an opacity layer in, so the dim we compute is the dim the browser actually draws.
 */
import { linearToSrgb } from './color';
import type { NormRect } from './cover';
import type { Scheme } from './surface';

/** A small luminance map of a photo: linear relative luminance (0–1), row-major. */
export type LumGrid = { width: number; height: number; data: ArrayLike<number> };

/** Brightness spread of a region, in sRGB-encoded values (0–1). */
export type RegionStats = { mean: number; p10: number; p90: number; std: number };

export type Readability = { dim: number; blur: number };

export const READABILITY = {
  /**
   * Light mode: the photo behind the text must reach at least this luminance so Google's dark
   * text (about #3c4043) keeps a 4.5:1 contrast.
   */
  lightMinLum: 0.4,
  /** Dark mode: the photo must stay under this luminance so light text (#e3e3e3) keeps 4.5:1. */
  darkMaxLum: 0.132,
  /** Pixels of blur per unit of brightness spread (std of V). */
  blurPerStd: 48,
  /** Below this the photo is already smooth; blur 0 keeps it sharp. */
  minUsefulBlur: 2,
  maxBlur: 16,
  /** A little dim always helps text sit on the photo. */
  minDim: 0.1,
  /** Never hide the photo entirely. */
  maxDim: 0.9,
} as const;

const clamp = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v));

const inside = (r: NormRect, u: number, v: number) =>
  u >= r.x && u < r.x + r.w && v >= r.y && v < r.y + r.h;

/**
 * Brightness statistics for the part of the luminance grid inside `rect` and outside `exclude`
 * (both as fractions). Frame placement uses `exclude` to skip the time grid, where the photo is hidden.
 */
export function regionStats(grid: LumGrid, rect: NormRect, exclude?: NormRect | null): RegionStats {
  return statsOf(grid, [rect], exclude ?? null);
}

/**
 * Brightness statistics for the part of the grid inside any of `rects` (and outside `exclude`).
 * A region like the day headers is several rectangles around the time grid.
 */
export function statsOf(
  grid: LumGrid,
  rects: NormRect[],
  exclude: NormRect | null = null,
): RegionStats {
  const { width: W, height: H, data } = grid;
  const live = rects.filter((r) => r.w > 0 && r.h > 0);
  let x0 = W;
  let y0 = H;
  let x1 = 0;
  let y1 = 0;
  for (const r of live) {
    x0 = Math.min(x0, clamp(Math.floor(r.x * W), 0, W));
    y0 = Math.min(y0, clamp(Math.floor(r.y * H), 0, H));
    x1 = Math.max(x1, clamp(Math.ceil((r.x + r.w) * W), 0, W));
    y1 = Math.max(y1, clamp(Math.ceil((r.y + r.h) * H), 0, H));
  }
  // Rectangles smaller than one grid cell still sample the cell they sit in.
  const all = live.length === 0 || x1 <= x0 || y1 <= y0;
  if (all) [x0, y0, x1, y1] = [0, 0, W, H];

  const hist = new Uint32Array(256);
  let n = 0;
  let sum = 0;
  let sumSq = 0;
  const wanted = (x: number, y: number) => {
    const u = (x + 0.5) / W;
    const v = (y + 0.5) / H;
    if (exclude && inside(exclude, u, v)) return false;
    return all || live.length === 1 || live.some((r) => inside(r, u, v));
  };
  for (let y = y0; y < y1; y++) {
    for (let x = x0; x < x1; x++) {
      if (!wanted(x, y)) continue;
      const v = linearToSrgb(clamp(data[y * W + x], 0, 1));
      hist[Math.round(v * 255)]++;
      sum += v;
      sumSq += v * v;
      n++;
    }
  }
  if (n === 0) return { mean: 0.5, p10: 0.5, p90: 0.5, std: 0 };

  const percentile = (p: number) => {
    const target = p * n;
    let seen = 0;
    for (let i = 0; i < 256; i++) {
      seen += hist[i];
      if (seen >= target) return i / 255;
    }
    return 1;
  };
  const mean = sum / n;
  return {
    mean,
    p10: percentile(0.1),
    p90: percentile(0.9),
    std: Math.sqrt(Math.max(0, sumSq / n - mean * mean)),
  };
}

/** Blur for a photo region: grows with how busy it is (brightness spread). */
export function autoBlur(stats: RegionStats): number {
  const R = READABILITY;
  const blur = clamp(Math.round(stats.std * R.blurPerStd), 0, R.maxBlur);
  return blur < R.minUsefulBlur ? 0 : blur;
}

/**
 * The smallest opacity of a backing with luminance `backingLum` that brings the worst part of
 * the photo (darkest 10% in light mode, brightest 10% in dark mode) to readable brightness for
 * the page's text. Blur evens the photo out, so the more blur, the closer the worst part gets to
 * the average.
 */
export function autoOpacity(
  stats: RegionStats,
  backingLum: number,
  scheme: Scheme,
  blur: number,
): number {
  const R = READABILITY;
  const smoothing = (blur / R.maxBlur) * 0.75;
  const vb = linearToSrgb(backingLum);
  let a: number;
  if (scheme === 'light') {
    const worst = stats.p10 + (stats.mean - stats.p10) * smoothing;
    const vt = linearToSrgb(R.lightMinLum);
    if (worst >= vt) a = 0;
    else if (vb <= vt) a = R.maxDim;
    else a = (vt - worst) / (vb - worst);
  } else {
    const worst = stats.p90 + (stats.mean - stats.p90) * smoothing;
    const vt = linearToSrgb(R.darkMaxLum);
    if (worst <= vt) a = 0;
    else if (vb >= vt) a = R.maxDim;
    else a = (worst - vt) / (worst - vb);
  }
  // Round up so the result never lands just short of the target.
  return clamp(Math.ceil(a * 100) / 100, R.minDim, R.maxDim);
}

/**
 * Dim and blur for a photo region.
 * - Blur grows with how busy the region is (brightness spread).
 * - Dim is the smallest veil of `surfaceLum` color that brings the worst part of the photo
 *   (darkest 10% in light mode, brightest 10% in dark mode) to readable brightness.
 *   Blur evens the photo out, so the more blur, the closer the worst part gets to the average.
 */
export function autoReadability(
  stats: RegionStats,
  surfaceLum: number,
  scheme: Scheme,
): Readability {
  const blur = autoBlur(stats);
  return { dim: autoOpacity(stats, surfaceLum, scheme, blur), blur };
}

/**
 * How busy a photo is where text sits: edge density from a Sobel filter (plus neighbour steps, for
 * one-cell detail) on the small luminance map (in sRGB-encoded values, like the eye sees). Lace, foliage and crowds score high; a sky or a
 * wall scores near 0. Measured per region, on the part of the photo that region shows.
 */
import { linearToSrgb } from './color';
import type { NormRect } from './cover';
import type { LumGrid } from './readability';

/** Mean gradient magnitude that counts as fully busy (score 1). */
const FULL = 0.35;

const inside = (r: NormRect, u: number, v: number) =>
  u >= r.x && u < r.x + r.w && v >= r.y && v < r.y + r.h;

/** Busyness 0 (flat) to 1 (very busy) of the part of `grid` inside any of `rects` (fractions). */
export function busyness(grid: LumGrid, rects: NormRect[]): number {
  const { width: W, height: H, data } = grid;
  if (W < 3 || H < 3) return 0;
  const v = (x: number, y: number) => linearToSrgb(Math.min(1, Math.max(0, data[y * W + x])));
  const live = rects.filter((r) => r.w > 0 && r.h > 0);
  let sum = 0;
  let n = 0;
  for (let y = 1; y < H - 1; y++) {
    for (let x = 1; x < W - 1; x++) {
      const u = (x + 0.5) / W;
      const w = (y + 0.5) / H;
      if (live.length && !live.some((r) => inside(r, u, w))) continue;
      const gx =
        v(x + 1, y - 1) +
        2 * v(x + 1, y) +
        v(x + 1, y + 1) -
        v(x - 1, y - 1) -
        2 * v(x - 1, y) -
        v(x - 1, y + 1);
      const gy =
        v(x - 1, y + 1) +
        2 * v(x, y + 1) +
        v(x + 1, y + 1) -
        v(x - 1, y - 1) -
        2 * v(x, y - 1) -
        v(x + 1, y - 1);
      // Sobel misses detail one cell wide (lace, text, grass at this scale): neighbour steps catch it.
      const fine = Math.hypot(v(x + 1, y) - v(x, y), v(x, y + 1) - v(x, y));
      sum += Math.max(Math.hypot(gx, gy) / 4, fine);
      n++;
    }
  }
  return n ? Math.min(1, sum / n / FULL) : 0;
}

/** Blur (px) for a busyness score: calm photos stay sharp, busy ones get up to 14 px. */
export function blurForBusyness(busy: number): number {
  const b = Math.round(Math.max(0, busy - 0.08) * 20);
  return b < 2 ? 0 : Math.min(14, b);
}

/** Busy photos get label backdrops automatically above this score. */
export const BUSY_FOR_BACKDROPS = 0.3;

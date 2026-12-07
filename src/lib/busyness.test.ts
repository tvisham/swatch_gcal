import { describe, expect, it } from 'vitest';
import { BUSY_FOR_BACKDROPS, blurForBusyness, busyness } from './busyness';
import type { LumGrid } from './readability';

const W = 120;
const H = 80;
const grid = (f: (x: number, y: number) => number): LumGrid => {
  const data = new Float32Array(W * H);
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) data[y * W + x] = f(x, y);
  return { width: W, height: H, data };
};

/** Pink lace: bright thread loops with dark holes, a few cells across. */
const lace = grid((x, y) => {
  const d = Math.hypot((x % 6) - 2.5, (y % 6) - 2.5);
  const thread = Math.abs(d - 2) < 0.8 || (x + y) % 9 === 0;
  return thread ? 0.75 : 0.12;
});
/** A clear sky: a soft gradient with a faint haze. */
const sky = grid((x, y) => 0.35 + 0.3 * (y / H) + 0.01 * Math.sin(x / 9));
/** A wall: flat. */
const wall = grid(() => 0.5);

describe('busyness', () => {
  it('ranks lace above sky above a flat wall', () => {
    const all = [{ x: 0, y: 0, w: 1, h: 1 }];
    const l = busyness(lace, all);
    const s = busyness(sky, all);
    expect(l).toBeGreaterThan(s);
    expect(s).toBeGreaterThanOrEqual(busyness(wall, all));
    expect(l).toBeGreaterThan(BUSY_FOR_BACKDROPS);
    expect(s).toBeLessThan(0.1);
  });
  it('one-cell detail counts (Sobel alone misses alternating stripes)', () => {
    const stripes = grid((x) => (x % 2 ? 0.9 : 0.05));
    expect(busyness(stripes, [{ x: 0, y: 0, w: 1, h: 1 }])).toBeGreaterThan(0.5);
  });
  it('is measured only inside the given parts of the photo', () => {
    const half = grid((x, y) => (x < W / 2 ? 0.4 : lace.data[y * W + x]));
    expect(busyness(half, [{ x: 0, y: 0, w: 0.45, h: 1 }])).toBeLessThan(0.05);
    expect(busyness(half, [{ x: 0.55, y: 0, w: 0.45, h: 1 }])).toBeGreaterThan(0.3);
  });
  it('busy photos get more blur; calm ones stay sharp', () => {
    expect(blurForBusyness(busyness(sky, []))).toBe(0);
    expect(blurForBusyness(busyness(lace, []))).toBeGreaterThan(5);
    expect(blurForBusyness(1)).toBe(14);
  });
});

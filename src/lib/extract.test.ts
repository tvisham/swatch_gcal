import { describe, expect, it } from 'vitest';
import { deltaE2000, hexToRgb } from './color';
import { EXTRACT, extractColors, seededRandom } from './extract';

/** RGBA buffer of `size` pixels, filled by `color(i)` (hex), fully opaque unless alpha given. */
function pixels(size: number, color: (i: number) => string, alpha = () => 255): Uint8ClampedArray {
  const data = new Uint8ClampedArray(size * 4);
  for (let i = 0; i < size; i++) {
    const { r, g, b } = hexToRgb(color(i))!;
    data.set([r, g, b, alpha()], i * 4);
  }
  return data;
}

/** A noisy "photo": a few base colors, each pixel jittered a little. */
function noisyPhoto(
  bases: string[],
  weights: number[],
  size = 10_000,
  seed = 1,
): Uint8ClampedArray {
  const rand = seededRandom(seed);
  const data = new Uint8ClampedArray(size * 4);
  const total = weights.reduce((a, b) => a + b, 0);
  for (let i = 0; i < size; i++) {
    let r = rand() * total;
    let k = 0;
    while (r >= weights[k]) r -= weights[k++];
    const base = hexToRgb(bases[k])!;
    const j = () => (rand() - 0.5) * 16;
    data.set([base.r + j(), base.g + j(), base.b + j(), 255], i * 4);
  }
  return data;
}

describe('seededRandom', () => {
  it('repeats for the same seed and stays in 0–1', () => {
    const a = seededRandom(42);
    const b = seededRandom(42);
    for (let i = 0; i < 100; i++) {
      const x = a();
      expect(x).toBe(b());
      expect(x).toBeGreaterThanOrEqual(0);
      expect(x).toBeLessThan(1);
    }
  });
});

describe('extractColors', () => {
  it('finds the exact colors of a two-color picture, biggest first', () => {
    const data = pixels(100, (i) => (i < 70 ? '#2f5d50' : '#e67c73'));
    const out = extractColors(data);
    expect(out.map((s) => s.hex)).toEqual(['#2f5d50', '#e67c73']);
    expect(out[0].share).toBeCloseTo(0.7, 10);
    expect(out[1].share).toBeCloseTo(0.3, 10);
  });

  it('a single-color picture gives one color', () => {
    const out = extractColors(pixels(400, () => '#fafaf7'));
    expect(out).toHaveLength(1);
    expect(out[0]).toMatchObject({ hex: '#fafaf7', share: 1 });
  });

  it('ignores transparent pixels', () => {
    const data = pixels(10, (i) => (i < 5 ? '#ff0000' : '#0000ff'));
    for (let i = 5; i < 10; i++) data[i * 4 + 3] = 0;
    expect(extractColors(data).map((s) => s.hex)).toEqual(['#ff0000']);
  });

  it('returns nothing for an empty or fully transparent picture', () => {
    expect(extractColors(new Uint8ClampedArray(0))).toEqual([]);
    expect(
      extractColors(
        pixels(
          10,
          () => '#ff0000',
          () => 0,
        ),
      ),
    ).toEqual([]);
  });

  it('gives the same colors every time for the same picture', () => {
    const photo = noisyPhoto(
      ['#1d3557', '#e63946', '#f1faee', '#a8dadc', '#457b9d'],
      [5, 1, 3, 2, 2],
    );
    expect(extractColors(photo)).toEqual(extractColors(photo));
  });

  it('recovers the main colors of a noisy photo, ranked by area', () => {
    const bases = ['#1d3557', '#f1faee', '#a8dadc', '#e63946'];
    const out = extractColors(noisyPhoto(bases, [5, 3, 2, 1]));
    // Each base color has an extracted color that looks nearly the same.
    for (const hex of bases) {
      const lab = extractColors(noisyPhoto([hex], [1]))[0].lab;
      expect(Math.min(...out.map((s) => deltaE2000(s.lab, lab)))).toBeLessThan(3);
    }
    // The biggest area comes first.
    expect(deltaE2000(out[0].lab, extractColors(noisyPhoto([bases[0]], [1]))[0].lab)).toBeLessThan(
      3,
    );
  });

  it('never returns more than k colors, no two alike, shares adding to 1', () => {
    // A rainbow gradient: lots of distinct colors.
    const rainbow = pixels(10_000, (i) => {
      const h = (i / 10_000) * 6;
      const x = Math.round((1 - Math.abs((h % 2) - 1)) * 255);
      const rgb = [
        [255, x, 0],
        [x, 255, 0],
        [0, 255, x],
        [0, x, 255],
        [x, 0, 255],
        [255, 0, x],
      ][Math.floor(h) % 6];
      return '#' + rgb.map((c) => c.toString(16).padStart(2, '0')).join('');
    });
    const out = extractColors(rainbow);
    expect(out.length).toBeLessThanOrEqual(EXTRACT.k);
    expect(out.length).toBeGreaterThanOrEqual(5);
    for (let i = 0; i < out.length; i++)
      for (let j = i + 1; j < out.length; j++)
        expect(deltaE2000(out[i].lab, out[j].lab)).toBeGreaterThanOrEqual(EXTRACT.mergeDeltaE);
    expect(out.reduce((s, c) => s + c.share, 0)).toBeCloseTo(1, 10);
    for (let i = 1; i < out.length; i++) expect(out[i].share).toBeLessThanOrEqual(out[i - 1].share);
  });

  // Typically ~20 ms; the generous limit only catches real slowdowns, not a busy machine.
  it('stays fast on a 100×100 picture', () => {
    const photo = noisyPhoto(
      ['#1d3557', '#e63946', '#f1faee', '#a8dadc', '#457b9d'],
      [5, 1, 3, 2, 2],
    );
    const t0 = performance.now();
    extractColors(photo);
    expect(performance.now() - t0).toBeLessThan(500);
  });
});

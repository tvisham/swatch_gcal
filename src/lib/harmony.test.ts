import { describe, expect, it } from 'vitest';
import { hexToRgb, rgbToLch } from './color';
import {
  anchorOf,
  harmonize,
  lookAlikes,
  MOOD_RANGE,
  paletteSize,
  ruleBreaks,
  simulate,
  type Seed,
} from './harmony';
import { HARMONY_MODES, MOODS } from './theme';

const lch = (hex: string) => rgbToLch(hexToRgb(hex)!);
const hueGap = (a: number, b: number) => {
  const d = Math.abs(a - b) % 360;
  return Math.min(d, 360 - d);
};

/** Pictures with very different color content. */
const PICTURES: Record<string, Seed[]> = {
  forest: [
    { hex: '#2f5d50', share: 0.4 },
    { hex: '#a7c4a0', share: 0.25 },
    { hex: '#e9e4d8', share: 0.2 },
    { hex: '#c8553d', share: 0.1 },
    { hex: '#1b1f1d', share: 0.05 },
  ],
  sunset: [
    { hex: '#f4a261', share: 0.3 },
    { hex: '#e76f51', share: 0.25 },
    { hex: '#264653', share: 0.2 },
    { hex: '#2a9d8f', share: 0.15 },
    { hex: '#e9c46a', share: 0.1 },
  ],
  nearlyGrey: [
    { hex: '#808080', share: 0.9 },
    { hex: '#8a8580', share: 0.1 },
  ],
  oneColor: [{ hex: '#1d3557', share: 1 }],
  eight: [
    '#d50000',
    '#e67c73',
    '#f4511e',
    '#f6bf26',
    '#33b679',
    '#0b8043',
    '#039be5',
    '#3f51b5',
  ].map((hex) => ({ hex, share: 1 / 8 })),
};

describe('harmonize: always the same answer', () => {
  it('same input gives the same palette', () => {
    for (const mode of HARMONY_MODES) {
      const input = { seeds: PICTURES.sunset, mode, mood: 'muted' as const, variant: 3 };
      expect(harmonize(input)).toEqual(harmonize(input));
    }
  });
  it('a reshuffle (other variant) gives a different palette, and back again', () => {
    const base = { seeds: PICTURES.forest, mode: 'analogous' as const, mood: 'vivid' as const };
    const a = harmonize({ ...base, variant: 0 });
    const b = harmonize({ ...base, variant: 1 });
    expect(b).not.toEqual(a);
    expect(harmonize({ ...base, variant: 0 })).toEqual(a);
  });
});

describe('harmonize: every output passes the rules', () => {
  for (const [name, seeds] of Object.entries(PICTURES)) {
    it(`${name}: every mode, mood and a few reshuffles`, () => {
      for (const mode of HARMONY_MODES) {
        for (const mood of MOODS) {
          for (const variant of [0, 1, 7]) {
            const palette = harmonize({ seeds, mode, mood, variant });
            expect(palette.length, `${mode}/${mood}/${variant}`).toBe(paletteSize(seeds.length));
            expect(ruleBreaks(palette), `${mode}/${mood}/${variant}: ${palette}`).toEqual([]);
            expect(new Set(palette).size).toBe(palette.length);
            // Every color still shows up as an event on a white calendar.
            for (const hex of palette) expect(lch(hex).L, hex).toBeLessThan(91);
          }
        }
      }
    });
  }
});

describe('harmonize: modes and moods', () => {
  it('triadic puts the first three colors about a third of the wheel apart', () => {
    const p = harmonize({ seeds: PICTURES.sunset, mode: 'triadic', mood: 'vivid' });
    const [a, b, c] = p.slice(0, 3).map((h) => lch(h).h);
    for (const [x, y] of [
      [a, b],
      [b, c],
      [a, c],
    ])
      expect(hueGap(x, y)).toBeGreaterThan(90);
  });
  it('complementary puts the second color opposite the first', () => {
    const p = harmonize({ seeds: PICTURES.forest, mode: 'complementary', mood: 'vivid' });
    expect(hueGap(lch(p[0]).h, lch(p[1]).h)).toBeGreaterThan(150);
  });
  it('analogous keeps the main colors near the anchor hue', () => {
    const seeds = PICTURES.forest;
    const p = harmonize({ seeds, mode: 'analogous', mood: 'muted' });
    const h0 = anchorOf(seeds.map((s) => ({ ...lch(s.hex), share: s.share }))).h;
    for (const hex of p.slice(0, 3)) expect(hueGap(lch(hex).h, h0)).toBeLessThanOrEqual(45);
  });
  it('match stays close to the picture', () => {
    const p = harmonize({ seeds: PICTURES.sunset, mode: 'match', mood: 'vivid' });
    expect(hueGap(lch(p[0]).h, lch('#f4a261').h)).toBeLessThan(15);
  });
  it('most colors sit inside the mood’s lightness range', () => {
    for (const mood of MOODS) {
      const p = harmonize({ seeds: PICTURES.sunset, mode: 'triadic', mood });
      const [lo, hi] = MOOD_RANGE[mood].L;
      const inside = p.filter((h) => lch(h).L >= lo - 1 && lch(h).L <= hi + 1).length;
      expect(inside, `${mood}: ${p}`).toBeGreaterThanOrEqual(Math.ceil(p.length / 2));
    }
  });
  it('pastel is lighter than dark', () => {
    const avgL = (p: string[]) => p.reduce((s, h) => s + lch(h).L, 0) / p.length;
    const args = { seeds: PICTURES.forest, mode: 'analogous' as const };
    expect(avgL(harmonize({ ...args, mood: 'pastel' }))).toBeGreaterThan(
      avgL(harmonize({ ...args, mood: 'dark' })) + 30,
    );
  });
});

describe('harmonize: locks', () => {
  it('locked colors stay exactly where they are; the rest still keep the rules', () => {
    const locked = new Map([
      [0, '#2f5d50'],
      [3, '#e9c46a'],
    ]);
    for (const variant of [0, 1, 2]) {
      const p = harmonize({
        seeds: PICTURES.sunset,
        mode: 'triadic',
        mood: 'vivid',
        variant,
        locked,
      });
      expect(p[0]).toBe('#2f5d50');
      expect(p[3]).toBe('#e9c46a');
      expect(ruleBreaks(p)).toEqual([]);
    }
  });
  it('a lock past the end makes the palette longer', () => {
    const p = harmonize({
      seeds: PICTURES.oneColor,
      mode: 'match',
      mood: 'muted',
      locked: new Map([[6, '#ffffff']]),
    });
    expect(p).toHaveLength(7);
    expect(p[6]).toBe('#ffffff');
  });
  it('no seeds, no palette', () => {
    expect(harmonize({ seeds: [], mode: 'match', mood: 'vivid' })).toEqual([]);
  });
});

describe('ruleBreaks', () => {
  it('flags unreadable and look-alike colors', () => {
    expect(ruleBreaks(['#777777'])).toEqual([
      expect.objectContaining({ kind: 'contrast', index: 0 }),
    ]);
    expect(ruleBreaks(['#2f5d50', '#2f5d52'])).toEqual([
      expect.objectContaining({ kind: 'distance', a: 0, b: 1 }),
    ]);
  });
});

describe('color vision check', () => {
  it('greys look the same to everyone', () => {
    for (const t of ['protan', 'deutan', 'tritan'] as const) {
      const g = hexToRgb(simulate('#808080', t))!;
      expect(Math.abs(g.r - 128) + Math.abs(g.g - 128) + Math.abs(g.b - 128)).toBeLessThan(4);
    }
  });
  it('a red and a green of the same lightness are flagged', () => {
    const found = lookAlikes(['#b5651d', '#6b8e23']);
    expect(found).toEqual([expect.objectContaining({ a: 0, b: 1 })]);
    expect(['deutan', 'protan']).toContain(found[0].type);
  });
  it('blue and orange are not', () => {
    expect(lookAlikes(['#1d4ed8', '#f59e0b'])).toEqual([]);
  });
});

describe('speed', () => {
  it('builds a palette quickly', () => {
    const t0 = performance.now();
    for (const mood of MOODS) harmonize({ seeds: PICTURES.eight, mode: 'triadic', mood });
    // Generous for slow CI machines; locally this is a few milliseconds per palette.
    expect(performance.now() - t0).toBeLessThan(1000);
  });
});

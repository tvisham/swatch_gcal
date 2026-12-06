/**
 * Harmony engine: turns a picture's main colors into a balanced, readable palette.
 *
 * Works in LCh (lightness, chroma, hue). Steps:
 * 1. Anchor on the most colorful large color; its hue is h₀.
 * 2. Target hues by mode (match keeps the picture's own colors).
 * 3. Each target takes the lightness and chroma of the picture color nearest in hue.
 * 4. Mood keeps lightness and chroma inside a range (vivid, muted, pastel, dark).
 * 5. Rules: every color reads with white or dark text (4.5:1) and no two colors are closer than
 *    ΔE 15. A color that breaks a rule moves to the nearest color that keeps them.
 * Locked colors stay exactly as they are. `variant` 0 is the plain result; other values give
 * reshuffled versions. The same input always gives the same palette.
 */
import {
  deltaE2000,
  hexToRgb,
  labToLch,
  lchToLab,
  lchToRgb,
  rgbToHex,
  rgbToLab,
  textContrast,
  toGamut,
  type LCh,
  type Lab,
} from './color';
import { seededRandom } from './extract';
import type { HarmonyMode, Mood } from './theme';

/** One main color of the picture and how much of it the picture covers (0–1). */
export type Seed = { hex: string; share: number };

export const RULES = {
  /** Text contrast every color must reach with white or dark ink. */
  minContrast: 4.5,
  /** Smallest CIEDE2000 distance between any two palette colors. */
  minDeltaE: 15,
  minColors: 5,
  maxColors: 8,
} as const;

/** Lightness and chroma ranges per mood. */
export const MOOD_RANGE: Record<Mood, { L: [number, number]; C: [number, number] }> = {
  vivid: { L: [35, 75], C: [45, 130] },
  muted: { L: [35, 78], C: [8, 28] },
  pastel: { L: [76, 88], C: [14, 36] },
  dark: { L: [16, 38], C: [16, 50] },
};

/** Hue offsets from h₀, most important first (the first colors go to the busiest calendars). */
const OFFSETS: Record<Exclude<HarmonyMode, 'match'>, number[]> = {
  analogous: [0, 30, -30, 15, -15, 22, -22, 8],
  complementary: [0, 180, 30, -30, 165, 195, 15, -15],
  triadic: [0, 120, 240, 20, 140, 260, -20, 100],
};

export type HarmonyInput = {
  seeds: Seed[];
  mode: HarmonyMode;
  mood: Mood;
  /** 0 = the plain palette; any other number = a reshuffled one. */
  variant?: number;
  /** Palette slot -> color to keep. */
  locked?: ReadonlyMap<number, string>;
};

const wrap = (h: number) => ((h % 360) + 360) % 360;
const hueDistance = (a: number, b: number) => {
  const d = Math.abs(wrap(a) - wrap(b));
  return Math.min(d, 360 - d);
};
const clamp = (v: number, [lo, hi]: [number, number]) => Math.min(hi, Math.max(lo, v));

/** How many colors a palette from `seedCount` picture colors has. */
export function paletteSize(seedCount: number): number {
  return Math.min(RULES.maxColors, Math.max(RULES.minColors, seedCount));
}

/** The most colorful color that covers a fair part of the picture. */
export function anchorOf(seeds: (LCh & { share: number })[]): LCh & { share: number } {
  return seeds.reduce((best, s) =>
    s.C * Math.sqrt(s.share) > best.C * Math.sqrt(best.share) ? s : best,
  );
}

/** The picture color closest in hue to `h` (grey colors only if there is nothing else). */
function nearestByHue(seeds: LCh[], h: number): LCh {
  const colorful = seeds.filter((s) => s.C >= 8);
  const pool = colorful.length ? colorful : seeds;
  return pool.reduce((best, s) => (hueDistance(s.h, h) < hueDistance(best.h, h) ? s : best));
}

/** Colors before the rules: what the mode and mood ask for. */
function targets(input: HarmonyInput, n: number): LCh[] {
  const seeds = input.seeds
    .map((s) => ({ hex: s.hex, share: s.share, rgb: hexToRgb(s.hex) }))
    .filter((s) => s.rgb)
    .map((s) => ({ ...labToLch(rgbToLab(s.rgb!)), share: s.share }));
  if (seeds.length === 0) return [];

  let out: LCh[];
  if (input.mode === 'match') {
    // The picture's own colors; if there are too few, lighter and darker versions of them.
    out = Array.from({ length: n }, (_, i) => {
      const s = seeds[i % seeds.length];
      const round = Math.floor(i / seeds.length);
      const shift = round === 0 ? 0 : (round % 2 ? 1 : -1) * 18 * Math.ceil(round / 2);
      return { L: s.L + shift, C: s.C, h: s.h };
    });
  } else {
    const h0 = anchorOf(seeds).h;
    out = OFFSETS[input.mode].slice(0, n).map((off, i) => {
      const h = wrap(h0 + off);
      const near = i === 0 ? anchorOf(seeds) : nearestByHue(seeds, h);
      return { L: near.L, C: near.C, h };
    });
  }

  // Reshuffle: a fresh but related palette, the same for the same variant number.
  if (input.variant) {
    const rand = seededRandom(Math.imul(input.variant, 0x9e3779b1));
    const turn = input.mode === 'match' ? 0 : (rand() - 0.5) * 40;
    out = out.map((c) => ({
      L: c.L + (rand() - 0.5) * 20,
      C: c.C * (0.85 + rand() * 0.3),
      h: wrap(c.h + turn + (rand() - 0.5) * 20),
    }));
  }

  const range = MOOD_RANGE[input.mood];
  return out.map((c) => toGamut({ L: clamp(c.L, range.L), C: clamp(c.C, range.C), h: c.h }));
}

type Placed = { hex: string; lab: Lab };

const placedOf = (lch: LCh): Placed => {
  const hex = rgbToHex(lchToRgb(toGamut(lch)));
  return { hex, lab: rgbToLab(hexToRgb(hex)!) };
};

/** True when `c` reads with text and stands apart from every color in `others`. */
function passes(c: Placed, others: Placed[]): boolean {
  if (textContrast(hexToRgb(c.hex)!) < RULES.minContrast) return false;
  return others.every((o) => deltaE2000(c.lab, o.lab) >= RULES.minDeltaE);
}

/** How far outside the mood's range a color is. */
const outside = (c: LCh, mood: Mood) => {
  const r = MOOD_RANGE[mood];
  return (
    Math.max(0, r.L[0] - c.L, c.L - r.L[1]) + Math.max(0, r.C[0] - c.C) * 0.5 // chroma above the range is fine if the gamut allows it
  );
};

/**
 * The color nearest to `want` that keeps the rules against `others`: tries lightness, chroma and
 * hue steps around it, nearest first, staying inside the mood where it can.
 */
function settle(want: LCh, others: Placed[], mood: Mood): Placed {
  const first = placedOf(want);
  if (passes(first, others)) return first;
  const wantLab = lchToLab(want);
  const candidates: { lch: LCh; score: number }[] = [];
  // Up to L 90: lighter colors would barely show against a white calendar.
  for (let L = 12; L <= 90; L += 3) {
    for (let dh = -180; dh < 180; dh += 10) {
      for (const f of [1, 0.7, 0.45]) {
        // Scored before gamut mapping (cheap); mapped only when tried below.
        const lch = { L, C: want.C * f, h: wrap(want.h + dh) };
        const lab = lchToLab(lch);
        const dist = Math.hypot(lab.L - wantLab.L, lab.a - wantLab.a, lab.b - wantLab.b);
        candidates.push({ lch, score: dist + outside(lch, mood) * 3 });
      }
    }
  }
  candidates.sort((a, b) => a.score - b.score);
  const tried = new Set<string>();
  for (const { lch } of candidates) {
    const p = placedOf(lch);
    if (tried.has(p.hex)) continue;
    tried.add(p.hex);
    if (passes(p, others)) return p;
  }
  return first; // nothing fits (only possible with many locked look-alike colors)
}

/** A palette (hex colors) from the picture's main colors. Empty if there are no seeds. */
export function harmonize(input: HarmonyInput): string[] {
  const locked = input.locked ?? new Map<number, string>();
  const lockedMax = Math.max(-1, ...locked.keys());
  const n = Math.max(paletteSize(input.seeds.length), lockedMax + 1);
  const wanted = targets(input, n);
  if (wanted.length === 0) return [];

  const out: (Placed | null)[] = Array.from({ length: n }, () => null);
  for (const [i, hex] of locked) {
    const rgb = hexToRgb(hex);
    if (rgb && i < n) out[i] = { hex: hex.toLowerCase(), lab: rgbToLab(rgb) };
  }
  for (let i = 0; i < n; i++) {
    if (out[i]) continue;
    const others = out.filter((p): p is Placed => p !== null);
    out[i] = settle(wanted[i % wanted.length], others, input.mood);
  }
  return out.map((p) => p!.hex);
}

// ---- Checks --------------------------------------------------------------------------------

export type RuleBreak =
  | { kind: 'contrast'; index: number; ratio: number }
  | { kind: 'distance'; a: number; b: number; deltaE: number };

/** Every place a palette breaks the readability or distinctness rule. */
export function ruleBreaks(palette: string[]): RuleBreak[] {
  const out: RuleBreak[] = [];
  const labs = palette.map((hex) => rgbToLab(hexToRgb(hex)!));
  palette.forEach((hex, i) => {
    const ratio = textContrast(hexToRgb(hex)!);
    if (ratio < RULES.minContrast) out.push({ kind: 'contrast', index: i, ratio });
  });
  for (let a = 0; a < labs.length; a++) {
    for (let b = a + 1; b < labs.length; b++) {
      const deltaE = deltaE2000(labs[a], labs[b]);
      if (deltaE < RULES.minDeltaE) out.push({ kind: 'distance', a, b, deltaE });
    }
  }
  return out;
}

// ---- Color vision ------------------------------------------------------------------------

export type Deficiency = 'protan' | 'deutan' | 'tritan';

/** Machado, Oliveira & Fernandes (2009), full severity, applied in linear RGB. */
const CVD: Record<Deficiency, number[][]> = {
  protan: [
    [0.152286, 1.052583, -0.204868],
    [0.114503, 0.786281, 0.099216],
    [-0.003882, -0.048116, 1.051998],
  ],
  deutan: [
    [0.367322, 0.860646, -0.227968],
    [0.280085, 0.672501, 0.047413],
    [-0.01182, 0.04294, 0.968881],
  ],
  tritan: [
    [1.255528, -0.076749, -0.178779],
    [-0.078411, 0.930809, 0.147602],
    [0.004733, 0.691367, 0.3039],
  ],
};

const toLinear = (c: number) => {
  const v = c / 255;
  return v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4;
};
const fromLinear = (l: number) => {
  const v = Math.min(1, Math.max(0, l));
  return 255 * (v <= 0.0031308 ? v * 12.92 : 1.055 * v ** (1 / 2.4) - 0.055);
};

/** How `hex` looks with the given color vision deficiency. */
export function simulate(hex: string, type: Deficiency): string {
  const { r, g, b } = hexToRgb(hex)!;
  const lin = [toLinear(r), toLinear(g), toLinear(b)];
  const [R, G, B] = CVD[type].map((row) => row[0] * lin[0] + row[1] * lin[1] + row[2] * lin[2]);
  return rgbToHex({ r: fromLinear(R), g: fromLinear(G), b: fromLinear(B) });
}

/** Colors closer than this under a simulated deficiency count as look-alikes. */
export const LOOKALIKE_DELTA_E = 10;

export type LookAlike = { a: number; b: number; type: Deficiency; deltaE: number };

/** Pairs of palette colors that people with a color vision deficiency may confuse. */
export function lookAlikes(palette: string[]): LookAlike[] {
  const out: LookAlike[] = [];
  for (const type of ['deutan', 'protan', 'tritan'] as const) {
    const labs = palette.map((hex) => rgbToLab(hexToRgb(simulate(hex, type))!));
    for (let a = 0; a < labs.length; a++) {
      for (let b = a + 1; b < labs.length; b++) {
        const deltaE = deltaE2000(labs[a], labs[b]);
        if (deltaE < LOOKALIKE_DELTA_E && !out.some((x) => x.a === a && x.b === b))
          out.push({ a, b, type, deltaE });
      }
    }
  }
  return out;
}

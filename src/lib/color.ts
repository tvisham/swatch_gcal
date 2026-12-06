/**
 * Color basics: parsing CSS colors, sRGB <-> linear light, relative luminance and contrast.
 * Also Lab / LCh conversions and CIEDE2000 color distance (ΔE).
 */

/** sRGB channels, 0–255. */
export type RGB = { r: number; g: number; b: number };
/** sRGB channels 0–255 plus alpha 0–1. */
export type RGBA = RGB & { a: number };

export const WHITE: RGB = { r: 255, g: 255, b: 255 };
export const BLACK: RGB = { r: 0, g: 0, b: 0 };

const clamp = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v));

/** Parses `#rgb` or `#rrggbb`. Returns null for anything else. */
export function hexToRgb(hex: string): RGB | null {
  const m = /^#?([0-9a-f]{3}|[0-9a-f]{6})$/i.exec(hex.trim());
  if (!m) return null;
  let h = m[1];
  if (h.length === 3) h = [...h].map((c) => c + c).join('');
  const n = parseInt(h, 16);
  return { r: (n >> 16) & 255, g: (n >> 8) & 255, b: n & 255 };
}

/** Formats as lowercase `#rrggbb`. Channels are rounded and clamped. */
export function rgbToHex({ r, g, b }: RGB): string {
  return (
    '#' +
    [r, g, b]
      .map((c) =>
        Math.round(clamp(c, 0, 255))
          .toString(16)
          .padStart(2, '0'),
      )
      .join('')
  );
}

function parseChannel(s: string): number {
  const v = s.endsWith('%') ? parseFloat(s) * 2.55 : parseFloat(s);
  return Number.isFinite(v) ? clamp(v, 0, 255) : NaN;
}

function parseAlpha(s: string): number {
  const v = s.endsWith('%') ? parseFloat(s) / 100 : parseFloat(s);
  return Number.isFinite(v) ? clamp(v, 0, 1) : NaN;
}

/**
 * Parses the color strings `getComputedStyle` returns (`rgb(...)`, `rgba(...)`, both comma and
 * space syntax), plus hex and `transparent`. Returns null for anything it does not understand.
 */
export function parseCssColor(input: string): RGBA | null {
  const s = input.trim().toLowerCase();
  if (s === 'transparent') return { r: 0, g: 0, b: 0, a: 0 };
  if (s.startsWith('#')) {
    const rgb = hexToRgb(s);
    return rgb ? { ...rgb, a: 1 } : null;
  }
  const m = /^rgba?\(([^)]*)\)$/.exec(s);
  if (!m) return null;
  const parts = m[1].split(/[\s,/]+/).filter(Boolean);
  if (parts.length < 3 || parts.length > 4) return null;
  const [r, g, b] = parts.slice(0, 3).map(parseChannel);
  const a = parts.length === 4 ? parseAlpha(parts[3]) : 1;
  if ([r, g, b, a].some(Number.isNaN)) return null;
  return { r, g, b, a };
}

/** sRGB-encoded channel (0–1) to linear light (0–1). */
export function srgbToLinear(c: number): number {
  return c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
}

/** Linear light (0–1) to sRGB-encoded channel (0–1). */
export function linearToSrgb(l: number): number {
  return l <= 0.0031308 ? 12.92 * l : 1.055 * l ** (1 / 2.4) - 0.055;
}

/** WCAG relative luminance, 0 (black) to 1 (white). */
export function relativeLuminance({ r, g, b }: RGB): number {
  return (
    0.2126 * srgbToLinear(r / 255) + 0.7152 * srgbToLinear(g / 255) + 0.0722 * srgbToLinear(b / 255)
  );
}

/** WCAG contrast ratio between two relative luminances, 1 to 21. */
export function luminanceContrast(l1: number, l2: number): number {
  const hi = Math.max(l1, l2);
  const lo = Math.min(l1, l2);
  return (hi + 0.05) / (lo + 0.05);
}

/** WCAG contrast ratio between two colors, 1 to 21. */
export function contrastRatio(a: RGB, b: RGB): number {
  return luminanceContrast(relativeLuminance(a), relativeLuminance(b));
}

// ---- Lab and LCh ------------------------------------------------------------------------
// CIE Lab (D65 white): L is lightness 0–100, a is green–red, b is blue–yellow. Distances in Lab
// match how different two colors look far better than distances in RGB.
// LCh is Lab in polar form: C is how colorful (chroma), h is the hue angle in degrees (0–360).

export type Lab = { L: number; a: number; b: number };
export type LCh = { L: number; C: number; h: number };

/** D65 reference white, as XYZ. */
const WHITE_XYZ = { X: 0.95047, Y: 1, Z: 1.08883 } as const;
const EPSILON = 216 / 24389;
const KAPPA = 24389 / 27;

const labF = (t: number) => (t > EPSILON ? Math.cbrt(t) : (KAPPA * t + 16) / 116);

export function rgbToLab({ r, g, b }: RGB): Lab {
  const R = srgbToLinear(r / 255);
  const G = srgbToLinear(g / 255);
  const B = srgbToLinear(b / 255);
  const fx = labF((0.4124564 * R + 0.3575761 * G + 0.1804375 * B) / WHITE_XYZ.X);
  const fy = labF((0.2126729 * R + 0.7151522 * G + 0.072175 * B) / WHITE_XYZ.Y);
  const fz = labF((0.0193339 * R + 0.119192 * G + 0.9503041 * B) / WHITE_XYZ.Z);
  return { L: 116 * fy - 16, a: 500 * (fx - fy), b: 200 * (fy - fz) };
}

/** Lab to sRGB channels (0–255, unrounded). Colors outside sRGB come back outside 0–255. */
export function labToRgb({ L, a, b }: Lab): RGB {
  const fy = (L + 16) / 116;
  const fx = fy + a / 500;
  const fz = fy - b / 200;
  const X = (fx ** 3 > EPSILON ? fx ** 3 : (116 * fx - 16) / KAPPA) * WHITE_XYZ.X;
  const Y = (L > KAPPA * EPSILON ? fy ** 3 : L / KAPPA) * WHITE_XYZ.Y;
  const Z = (fz ** 3 > EPSILON ? fz ** 3 : (116 * fz - 16) / KAPPA) * WHITE_XYZ.Z;
  const enc = (lin: number) => 255 * (lin < 0 ? -linearToSrgb(-lin) : linearToSrgb(lin));
  return {
    r: enc(3.2404542 * X - 1.5371385 * Y - 0.4985314 * Z),
    g: enc(-0.969266 * X + 1.8760108 * Y + 0.041556 * Z),
    b: enc(0.0556434 * X - 0.2040259 * Y + 1.0572252 * Z),
  };
}

/** True when the color fits in sRGB (with a little rounding slack). */
export function inGamut({ r, g, b }: RGB): boolean {
  return [r, g, b].every((c) => c >= -0.5 && c <= 255.5);
}

const RAD = Math.PI / 180;
const hueOf = (b: number, a: number) => {
  if (a === 0 && b === 0) return 0;
  const h = Math.atan2(b, a) / RAD;
  return h < 0 ? h + 360 : h;
};

export function labToLch({ L, a, b }: Lab): LCh {
  return { L, C: Math.hypot(a, b), h: hueOf(b, a) };
}

export function lchToLab({ L, C, h }: LCh): Lab {
  return { L, a: C * Math.cos(h * RAD), b: C * Math.sin(h * RAD) };
}

export const rgbToLch = (rgb: RGB): LCh => labToLch(rgbToLab(rgb));
export const lchToRgb = (lch: LCh): RGB => labToRgb(lchToLab(lch));
export const hexToLab = (hex: string): Lab | null => {
  const rgb = hexToRgb(hex);
  return rgb ? rgbToLab(rgb) : null;
};
export const labToHex = (lab: Lab): string => rgbToHex(labToRgb(lab));

/** Squared straight-line distance in Lab (ΔE76²). Cheap; used inside k-means. */
export function labDistanceSq(p: Lab, q: Lab): number {
  return (p.L - q.L) ** 2 + (p.a - q.a) ** 2 + (p.b - q.b) ** 2;
}

/**
 * CIEDE2000 color difference: about 1 is the smallest difference most people notice, 2–10 is
 * "similar", and above about 15 two colors read as clearly different.
 */
export function deltaE2000(p: Lab, q: Lab): number {
  const C1 = Math.hypot(p.a, p.b);
  const C2 = Math.hypot(q.a, q.b);
  const Cbar7 = ((C1 + C2) / 2) ** 7;
  const G = 0.5 * (1 - Math.sqrt(Cbar7 / (Cbar7 + 25 ** 7)));
  const a1 = (1 + G) * p.a;
  const a2 = (1 + G) * q.a;
  const C1p = Math.hypot(a1, p.b);
  const C2p = Math.hypot(a2, q.b);
  const h1 = hueOf(p.b, a1);
  const h2 = hueOf(q.b, a2);
  const both = C1p * C2p !== 0;

  const dL = q.L - p.L;
  const dC = C2p - C1p;
  let dh = 0;
  if (both) {
    dh = h2 - h1;
    if (dh > 180) dh -= 360;
    else if (dh < -180) dh += 360;
  }
  const dH = 2 * Math.sqrt(C1p * C2p) * Math.sin((dh / 2) * RAD);

  const Lbar = (p.L + q.L) / 2;
  const Cbar = (C1p + C2p) / 2;
  let hbar = h1 + h2;
  if (both) {
    if (Math.abs(h1 - h2) <= 180) hbar = (h1 + h2) / 2;
    else hbar = h1 + h2 < 360 ? (h1 + h2 + 360) / 2 : (h1 + h2 - 360) / 2;
  }
  const T =
    1 -
    0.17 * Math.cos((hbar - 30) * RAD) +
    0.24 * Math.cos(2 * hbar * RAD) +
    0.32 * Math.cos((3 * hbar + 6) * RAD) -
    0.2 * Math.cos((4 * hbar - 63) * RAD);
  const dTheta = 30 * Math.exp(-(((hbar - 275) / 25) ** 2));
  const Cbar7p = Cbar ** 7;
  const Rc = 2 * Math.sqrt(Cbar7p / (Cbar7p + 25 ** 7));
  const Sl = 1 + (0.015 * (Lbar - 50) ** 2) / Math.sqrt(20 + (Lbar - 50) ** 2);
  const Sc = 1 + 0.045 * Cbar;
  const Sh = 1 + 0.015 * Cbar * T;
  const Rt = -Math.sin(2 * dTheta * RAD) * Rc;
  return Math.sqrt((dL / Sl) ** 2 + (dC / Sc) ** 2 + (dH / Sh) ** 2 + Rt * (dC / Sc) * (dH / Sh));
}

/**
 * The closest displayable color: lowers chroma (keeping lightness and hue) until the color fits
 * in sRGB. Lightness is clamped to 0–100.
 */
export function toGamut(lch: LCh): LCh {
  const L = Math.min(100, Math.max(0, lch.L));
  const fits = (C: number) => inGamut(lchToRgb({ L, C, h: lch.h }));
  if (fits(lch.C)) return { ...lch, L };
  let lo = 0;
  let hi = lch.C;
  for (let i = 0; i < 20; i++) {
    const mid = (lo + hi) / 2;
    if (fits(mid)) lo = mid;
    else hi = mid;
  }
  return { L, C: lo, h: lch.h };
}

/** Dark ink used for text on light colors (Google's own near-black). */
export const INK = '#1f1f1f';

/** White or dark ink, whichever has more contrast on `fill`. */
export function readableText(fill: RGB): string {
  const ink = hexToRgb(INK)!;
  return contrastRatio(fill, WHITE) >= contrastRatio(fill, ink) ? '#ffffff' : INK;
}

/** Contrast of the text Swatch draws on `fill` (white or dark ink, whichever is better). */
export function textContrast(fill: RGB): number {
  return Math.max(contrastRatio(fill, WHITE), contrastRatio(fill, hexToRgb(INK)!));
}

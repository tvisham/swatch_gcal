/**
 * Color basics: parsing CSS colors, sRGB <-> linear light, relative luminance and contrast.
 * Phase 2 adds Lab / LCh conversions and color distance (ΔE) to this file.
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

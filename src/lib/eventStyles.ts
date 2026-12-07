/**
 * Event styles: names, and the colors each event needs to draw them.
 *
 * Styles are CSS (src/content/styles/events/*.css) keyed on `data-swatch-style` on the page root.
 * They read per-event colors from CSS variables, computed here from the calendar's color and the
 * page's panel color (`paper`), so they work in light and dark mode:
 *   --swatch-c          the calendar color          --swatch-ink        text on it
 *   --swatch-tone       soft fill (pill, journal)   --swatch-tone-ink   text on the soft fill
 *   --swatch-line       the calendar color, readable as text or a line on the panel
 *   --swatch-glass      see-through fill (frosted)  --swatch-glass-ink  text on it
 */
import {
  contrastRatio,
  hexToRgb,
  lchToRgb,
  relativeLuminance,
  rgbToHex,
  rgbToLch,
  toGamut,
  type RGB,
} from './color';
import { eventTitleShade } from './textColors';
import type { EventStyle, TextSetting, TextStyle } from './theme';

export const EVENT_STYLE_INFO: Record<EventStyle, { label: string; hint: string }> = {
  default: { label: 'Default', hint: "Google's look with your colors" },
  pill: { label: 'Soft pill', hint: 'Rounded, soft fill, deeper text' },
  outline: { label: 'Outline', hint: 'Panel-colored fill, colored border and stripe' },
  frosted: { label: 'Frosted', hint: 'See-through fill over your background' },
  journal: { label: 'Journal', hint: 'Handwritten titles, washi-tape strip' },
};

/** Attribute on the page root naming the event style. */
export const STYLE_ATTR = 'data-swatch-style';
/** Attribute marking an event's main colored fill (the chip itself). */
export const EVENT_ATTR = 'data-swatch-ev';
/**
 * How tall an event chip is: `tall` (48 px and up, an hour or more in week view), `medium`
 * (36-48 px: two short lines), `short` one line of a large font (under 45 minutes), `tiny` one
 * small line (month view, 15-minute events).
 */
export type ChipSize = 'tall' | 'medium' | 'short' | 'tiny';
export const CHIP_HEIGHTS = { tall: 48, short: 36, tiny: 22 } as const;
export function chipSize(heightPx: number): ChipSize {
  if (heightPx < CHIP_HEIGHTS.tiny) return 'tiny';
  if (heightPx < CHIP_HEIGHTS.short) return 'short';
  return heightPx < CHIP_HEIGHTS.tall ? 'medium' : 'tall';
}

/** Attribute marking today's date marker. */
export const TODAY_ATTR = 'data-swatch-today';

/** Text contrast every style keeps (WCAG AA for normal text). */
export const MIN_TEXT_CONTRAST = 4.5;
/** How opaque the frosted fill is. */
export const GLASS_ALPHA = 0.55;

export type EventVars = {
  c: string;
  ink: string;
  tone: string;
  toneInk: string;
  line: string;
  glass: string;
  glassInk: string;
};

const isDark = (paper: RGB) => relativeLuminance(paper) < 0.2;

/** The same hue at lightness `L` (chroma at most `maxC`). */
const atL = (hex: string, L: number, maxC: number): RGB => {
  const lch = rgbToLch(hexToRgb(hex)!);
  return lchToRgb(toGamut({ L, C: Math.min(lch.C, maxC), h: lch.h }));
};

/**
 * Steps lightness from `L` in `dir` (+1 lighter, -1 darker) until the color reaches
 * `MIN_TEXT_CONTRAST` against `against`.
 */
function readableOn(hex: string, L: number, maxC: number, against: RGB, dir: 1 | -1): RGB {
  for (let l = L; l >= 0 && l <= 100; l += dir * 2) {
    const c = atL(hex, l, maxC);
    if (contrastRatio(c, against) >= MIN_TEXT_CONTRAST) return c;
  }
  return dir > 0 ? { r: 255, g: 255, b: 255 } : { r: 0, g: 0, b: 0 };
}

const mix = (a: RGB, b: RGB, t: number): RGB => ({
  r: a.r * t + b.r * (1 - t),
  g: a.g * t + b.g * (1 - t),
  b: a.b * t + b.b * (1 - t),
});

/**
 * Colors for one calendar color on a page whose panels are `paper`. Titles on the fill follow the
 * event-title role (tinted to the calendar's hue by default; black or white only in Classic).
 */
export function eventVars(
  hex: string,
  paper: RGB,
  style: TextStyle = 'tinted',
  titles: TextSetting = { mode: 'auto' },
): EventVars {
  const c = hexToRgb(hex) ?? { r: 128, g: 128, b: 128 };
  const dark = isDark(paper);
  const tone = dark ? atL(hex, 28, 22) : atL(hex, 91, 24);
  const toneInk = dark ? readableOn(hex, 86, 26, tone, 1) : readableOn(hex, 30, 45, tone, -1);
  const line = dark
    ? readableOn(hex, Math.max(72, rgbToLch(c).L), 80, paper, 1)
    : readableOn(hex, Math.min(45, rgbToLch(c).L), 80, paper, -1);
  const glassOnPaper = mix(c, paper, GLASS_ALPHA);
  const r = Math.round;
  return {
    c: rgbToHex(c),
    ink: eventTitleShade(rgbToHex(c), titles, style).color,
    tone: rgbToHex(tone),
    toneInk: rgbToHex(toneInk),
    line: rgbToHex(line),
    glass: `rgb(${r(c.r)} ${r(c.g)} ${r(c.b)} / ${GLASS_ALPHA})`,
    glassInk: eventTitleShade(rgbToHex(glassOnPaper), titles, style).color,
  };
}

/** The variables as a CSS declaration list. */
export function eventVarsCss(v: EventVars): string {
  return [
    `--swatch-c: ${v.c}`,
    `--swatch-ink: ${v.ink}`,
    `--swatch-tone: ${v.tone}`,
    `--swatch-tone-ink: ${v.toneInk}`,
    `--swatch-line: ${v.line}`,
    `--swatch-glass: ${v.glass}`,
    `--swatch-glass-ink: ${v.glassInk}`,
  ].join('; ');
}

/** Accent variables for the today marker, set on the page root. */
export function accentVars(accentHex: string, paper: RGB): Record<string, string> {
  const v = eventVars(accentHex, paper);
  return {
    '--swatch-accent': v.c,
    '--swatch-accent-ink': v.ink,
    '--swatch-accent-line': v.line,
    '--swatch-accent-tone': v.tone,
    '--swatch-accent-tone-ink': v.toneInk,
  };
}

/**
 * Per-calendar event images: a picture inside each event of one calendar, under a see-through
 * overlay tinted with that calendar's palette color, with black or white text chosen for 4.5:1.
 *
 * The picture's brightness is summed up once, when it is uploaded, as luminance percentiles
 * (`ImageLum`). Text must stay readable over the bright and dark parts of whatever crop a chip
 * shows, so the math works on the range between two percentiles:
 *   - normal chips:  10th to 90th percentile (a stray highlight may touch a letter)
 *   - tiny chips:    2nd to 98th (one small line, often on the busiest part); if the overlay is
 *                    not enough there, tiny chips drop the picture and show the overlay color solid.
 */
import { contrastRatio, hexToRgb, INK, linearToSrgb, readableText, WHITE, type RGB } from './color';
import type { Focus } from './cover';
import type { ChipSize } from './eventStyles';
import type { CalendarImage, Theme } from './theme';

/** Event pictures are shrunk to this width (enough for the widest day-view event). */
export const EVENT_IMAGE_WIDTH = 600;
/** Storage key prefix of event pictures in chrome.storage.local. */
export const EVENT_IMAGE_PREFIX = 'img:';
/** Text contrast the overlay is set for. */
export const IMAGE_TEXT_CONTRAST = 4.5;

/** Brightness of a picture: relative-luminance percentiles. */
export type ImageLum = { p02: number; p10: number; p90: number; p98: number };

/** An event picture as stored: the JPEG and its brightness summary. */
export type StoredEventImage = {
  dataUrl: string;
  width: number;
  height: number;
  lum: ImageLum;
  /** When it was added (ms), for the "recent" list. */
  added: number;
};

export function isStoredEventImage(v: unknown): v is StoredEventImage {
  if (typeof v !== 'object' || v === null) return false;
  const o = v as Record<string, unknown>;
  const lum = o.lum as Record<string, unknown> | undefined;
  return (
    typeof o.dataUrl === 'string' &&
    o.dataUrl.startsWith('data:image/') &&
    typeof o.width === 'number' &&
    typeof o.height === 'number' &&
    typeof lum === 'object' &&
    lum !== null &&
    ['p02', 'p10', 'p90', 'p98'].every((k) => typeof lum[k] === 'number')
  );
}

/** Luminance percentiles of a picture's pixels (each 0..1). */
export function lumPercentiles(data: ArrayLike<number>): ImageLum {
  const sorted = Float32Array.from(data).sort();
  const at = (p: number) =>
    sorted.length ? sorted[Math.min(sorted.length - 1, Math.floor(p * sorted.length))] : 0.5;
  return { p02: at(0.02), p10: at(0.1), p90: at(0.9), p98: at(0.98) };
}

const INK_RGB = hexToRgb(INK)!;

/** A gray pixel of luminance `lum` under `tint` at `alpha` (how the browser blends, in sRGB). */
export function blendOver(tint: RGB, alpha: number, lum: number): RGB {
  const g = linearToSrgb(lum) * 255;
  const mix = (c: number) => alpha * c + (1 - alpha) * g;
  return { r: mix(tint.r), g: mix(tint.g), b: mix(tint.b) };
}

/** The lowest contrast `ink` gets over the pixels between `lo` and `hi` luminance. */
function worstContrast(ink: RGB, tint: RGB, alpha: number, lo: number, hi: number): number {
  return Math.min(
    contrastRatio(ink, blendOver(tint, alpha, lo)),
    contrastRatio(ink, blendOver(tint, alpha, hi)),
  );
}

type Range = { lo: number; hi: number };
const NORMAL = (s: ImageLum): Range => ({ lo: s.p10, hi: s.p90 });
const TINY = (s: ImageLum): Range => ({ lo: s.p02, hi: s.p98 });

/** White or dark ink, whichever reads better over the range at this overlay, and how well. */
/**
 * The text color over the range at this overlay, and how well it reads: the one the user chose,
 * or with 'auto', white or dark ink, whichever reads better.
 */
function bestInk(
  tint: RGB,
  alpha: number,
  r: Range,
  text: TextChoice = 'auto',
): { ink: string; contrast: number } {
  const white = { ink: '#ffffff', contrast: worstContrast(WHITE, tint, alpha, r.lo, r.hi) };
  const dark = { ink: INK, contrast: worstContrast(INK_RGB, tint, alpha, r.lo, r.hi) };
  if (text === 'light') return white;
  if (text === 'dark') return dark;
  return white.contrast >= dark.contrast ? white : dark;
}

/** Text color on a calendar's picture events: picked automatically, or always dark or white. */
export type TextChoice = CalendarImage['text'];
export const TEXT_CHOICES: { value: TextChoice; label: string }[] = [
  { value: 'auto', label: 'Auto' },
  { value: 'dark', label: 'Black' },
  { value: 'light', label: 'White' },
];

const toRgb = (hex: string) => hexToRgb(hex) ?? { r: 128, g: 128, b: 128 };

/**
 * The lightest overlay (0..1, in steps of 0.01) that keeps the title at 4.5:1 on normal chips,
 * with the chosen text color. 1 (solid) when even that is not enough.
 */
export function autoOverlay(lum: ImageLum, tintHex: string, text: TextChoice = 'auto'): number {
  const tint = toRgb(tintHex);
  for (let i = 0; i <= 100; i++) {
    const a = i / 100;
    if (bestInk(tint, a, NORMAL(lum), text).contrast >= IMAGE_TEXT_CONTRAST) return a;
  }
  return 1;
}

export type ImageLook = {
  /** Text color on chips that show the picture. */
  ink: string;
  /** Worst title contrast on normal chips. */
  contrast: number;
  /** True when tiny chips show the picture; false when they fall back to the solid color. */
  tinyShowsImage: boolean;
  /** Text color on tiny chips. */
  tinyInk: string;
};

/**
 * How a calendar's events look with this picture, tint, overlay and text choice. A tiny chip that
 * falls back to the solid color keeps whichever text reads on that color, whatever the choice.
 */
export function imageLook(
  lum: ImageLum,
  tintHex: string,
  overlay: number,
  text: TextChoice = 'auto',
): ImageLook {
  const tint = toRgb(tintHex);
  const normal = bestInk(tint, overlay, NORMAL(lum), text);
  const tiny = bestInk(tint, overlay, TINY(lum), text);
  const tinyShowsImage = tiny.contrast >= IMAGE_TEXT_CONTRAST;
  return {
    ink: normal.ink,
    contrast: normal.contrast,
    tinyShowsImage,
    tinyInk: tinyShowsImage ? tiny.ink : readableText(tint),
  };
}

/** Whether a chip of this size shows the picture (tiny chips may fall back to solid color). */
export const chipShowsImage = (size: ChipSize, look: ImageLook) =>
  size !== 'tiny' || look.tinyShowsImage;

/** Attribute on an event chip naming its calendar (Google's color, no '#'), set only for calendars with a picture. */
export const CAL_ATTR = 'data-swatch-cal';
export const calAttrValue = (key: string) => key.replace('#', '').toLowerCase();

/** The journal tape strip, kept on top of the picture (see styles/events/journal.css). */
const TAPE =
  'repeating-linear-gradient(90deg, color-mix(in srgb, var(--swatch-c) 75%, transparent) 0 7px, color-mix(in srgb, var(--swatch-c) 45%, transparent) 7px 14px)';

export type EventImageRule = {
  /** Calendar key (Google's color). */
  key: string;
  dataUrl: string;
  focus: Focus;
  /** The calendar's palette color. */
  tint: string;
  overlay: number;
  look: ImageLook;
};

const pct = (v: number) => `${Math.round(v * 1000) / 10}%`;
const rgba = (hex: string, a: number) => {
  const { r, g, b } = toRgb(hex);
  return `rgb(${r} ${g} ${b} / ${Math.round(a * 1000) / 1000})`;
};

/**
 * The stylesheet rules for one calendar's picture. `:root` makes them win over the event styles
 * and the recolorer, whatever order the stylesheets load in. The picture is set once, as a
 * variable, so the data URL appears once per calendar.
 */
export function eventImageCss(rule: EventImageRule): string {
  const ev = `[data-swatch-ev][${CAL_ATTR}="${calAttrValue(rule.key)}"]`;
  const at = `:root ${ev}`;
  const big = rule.look.tinyShowsImage ? at : `${at}:not([data-swatch-ev='tiny'])`;
  const veil = rgba(rule.tint, rule.overlay);
  const pos = `${pct(rule.focus[0])} ${pct(rule.focus[1])}`;
  const layers = `linear-gradient(${veil}, ${veil}), var(--swatch-img)`;
  const out = [
    `${at} { --swatch-img: url("${rule.dataUrl}"); }`,
    // Inside the border (Outline keeps its colored border and stripe around the picture).
    `${big} { background-image: ${layers} !important; background-size: cover !important;` +
      ` background-position: ${pos} !important; background-repeat: no-repeat !important;` +
      ` background-origin: padding-box !important; background-clip: padding-box !important; }`,
    `${big}, ${big} * { color: ${rule.look.ink} !important; }`,
    // Journal: the tape strip stays on top of the picture.
    `:root[data-swatch-style='journal'] ${ev}${rule.look.tinyShowsImage ? '' : ":not([data-swatch-ev='tiny'])"}` +
      ` { background-image: ${TAPE}, ${layers} !important;` +
      ` background-size: 100% 5px, cover, cover !important;` +
      ` background-position: top left, ${pos}, ${pos} !important; }`,
  ];
  if (!rule.look.tinyShowsImage) {
    const tiny = `${at}[data-swatch-ev='tiny']`;
    out.push(
      `${tiny} { background-color: ${rule.tint} !important; }`,
      `${tiny}, ${tiny} * { color: ${rule.look.tinyInk} !important; }`,
    );
  }
  return out.join('\n');
}

/** The picture keys a set of themes still uses. */
export function imageKeysInUse(themes: Pick<Theme, 'calendarImages'>[]): Set<string> {
  const keys = new Set<string>();
  for (const t of themes) for (const c of Object.values(t.calendarImages)) keys.add(c.imageKey);
  return keys;
}

/**
 * Stored event pictures no theme uses, except the newest `keepRecent` (offered as "recent").
 * `stored` maps each `img:` key to when it was added.
 */
export function unusedImageKeys(
  stored: Record<string, number>,
  themes: Pick<Theme, 'calendarImages'>[],
  keepRecent: number,
): string[] {
  const used = imageKeysInUse(themes);
  const unused = Object.entries(stored)
    .filter(([k]) => k.startsWith(EVENT_IMAGE_PREFIX) && !used.has(k))
    .sort((a, b) => b[1] - a[1]);
  return unused.slice(keepRecent).map(([k]) => k);
}

/** A new calendar picture setting with the overlay at 4.5:1. */
export function newCalendarImage(
  imageKey: string,
  lum: ImageLum,
  tintHex: string,
  focus: Focus = [0.5, 0.5],
): CalendarImage {
  return { imageKey, focus, overlay: autoOverlay(lum, tintHex), text: 'auto' };
}

/**
 * Calendars that share one Google color, by name (from the calendar list in Google's sidebar).
 * Swatch tells calendars apart by color only, so these can't be styled separately.
 */
export function sharedColorGroups(
  names: { name: string; key: string }[],
): { key: string; names: string[] }[] {
  const byKey = new Map<string, string[]>();
  for (const { name, key } of names) {
    const list = byKey.get(key) ?? [];
    if (!list.includes(name)) list.push(name);
    byKey.set(key, list);
  }
  return [...byKey]
    .filter(([, list]) => list.length > 1)
    .map(([key, list]) => ({ key, names: list }));
}

/** "A and B use", "A, B and C use". */
export function sameColorWarning(names: string[]): string {
  const list = names.length > 1 ? `${names.slice(0, -1).join(', ')} and ${names.at(-1)}` : names[0];
  return `${list} use the same Google color; change one in Google Calendar to style them separately.`;
}

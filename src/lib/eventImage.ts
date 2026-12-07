/**
 * Per-calendar event images: a picture inside each event of one calendar, with the title kept
 * readable (4.5:1) in a color that matches the theme.
 *
 * Two layouts:
 *   - Title bar (default): a strip in the calendar's color holds the title; the picture fills the
 *     rest of the chip under a light overlay in the same color.
 *   - Overlay: the picture fills the chip under a see-through overlay; the title sits on top.
 *
 * Contrast is measured on the part of the picture a chip actually shows (the focal point and the
 * chip's shape decide the crop), on its busiest part, using a small luminance map stored with the
 * upload. Small chips don't show the picture at all: under 48 px tall (under an hour in week view)
 * only the Title bar fits, under 36 px (under 45 minutes, month chips) the chip stays solid color.
 */
import { contrastRatio, hexToRgb, INK, linearToSrgb, WHITE, type RGB } from './color';
import { coverBox, regionInImage, type Focus, type NormRect } from './cover';
import { busyness } from './busyness';
import type { ChipSize } from './eventStyles';
import type { LumGrid } from './readability';
import {
  backdropContrast,
  mergeBackdrops,
  resolveRole,
  solidBackdrop,
  type Backdrop,
} from './textColors';
import type { CalendarImage, EventImageLayout, TextSetting, TextStyle, Theme } from './theme';

/** Event pictures are shrunk to this width (enough for the widest day-view event). */
export const EVENT_IMAGE_WIDTH = 600;
/** Storage key prefix of event pictures in chrome.storage.local. */
export const EVENT_IMAGE_PREFIX = 'img:';
/** Text contrast the overlay is set for. */
export const IMAGE_TEXT_CONTRAST = 4.5;
/** Width of the luminance map stored with each picture. */
export const IMAGE_GRID_WIDTH = 40;

/** Brightness of a picture: relative-luminance percentiles. */
export type ImageLum = { p02: number; p10: number; p90: number; p98: number };

/** A small luminance map of a picture (linear luminance, row by row). */
export type ImageGrid = { w: number; h: number; data: number[] };

/** An event picture as stored: the JPEG and its brightness summary. */
export type StoredEventImage = {
  dataUrl: string;
  width: number;
  height: number;
  lum: ImageLum;
  /** Luminance map, for measuring the part a chip shows (pictures from before it was added have none). */
  grid?: ImageGrid;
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

/** A luminance map shrunk to `width` columns (cell averages, 3 decimals), small enough to store. */
export function imageGrid(lum: LumGrid, width = IMAGE_GRID_WIDTH): ImageGrid {
  const w = Math.max(1, Math.min(width, lum.width));
  const h = Math.max(1, Math.round((lum.height * w) / lum.width));
  const data: number[] = [];
  for (let y = 0; y < h; y++)
    for (let x = 0; x < w; x++) {
      const x0 = Math.floor((x * lum.width) / w);
      const x1 = Math.max(x0 + 1, Math.floor(((x + 1) * lum.width) / w));
      const y0 = Math.floor((y * lum.height) / h);
      const y1 = Math.max(y0 + 1, Math.floor(((y + 1) * lum.height) / h));
      let sum = 0;
      for (let yy = y0; yy < y1; yy++)
        for (let xx = x0; xx < x1; xx++) sum += lum.data[yy * lum.width + xx];
      data.push(Math.round((sum / ((x1 - x0) * (y1 - y0))) * 1000) / 1000);
    }
  return { w, h, data };
}

/** The darkest and lightest parts text may sit on (linear luminance). */
export type Range = { lo: number; hi: number };

/** The whole picture's range (pictures without a luminance map). */
export const wholeRange = (s: ImageLum): Range => ({ lo: s.p10, hi: s.p90 });

/** Chip shapes (width / height) the crop is checked at: a week-view hour and a wide day-view chip. */
export const CHIP_ASPECTS = [1.5, 4] as const;

const pctile = (vals: number[], p: number) => {
  const s = [...vals].sort((a, b) => a - b);
  return s.length ? s[Math.min(s.length - 1, Math.floor(p * s.length))] : 0.5;
};

function cellsIn(g: ImageGrid, r: NormRect): number[] {
  const out: number[] = [];
  for (let y = 0; y < g.h; y++)
    for (let x = 0; x < g.w; x++) {
      const u = (x + 0.5) / g.w;
      const v = (y + 0.5) / g.h;
      if (u >= r.x && u < r.x + r.w && v >= r.y && v < r.y + r.h) out.push(g.data[y * g.w + x]);
    }
  return out;
}

/**
 * The range text meets on the part of the picture a chip shows: for each chip shape, the crop at
 * the focal point; within it, the whole crop's 10th-90th percentile widened by the 5th-95th of its
 * busiest quarter (where a letter is most likely to land on a hard edge).
 */
export function patchRange(
  img: Pick<StoredEventImage, 'lum' | 'grid' | 'width' | 'height'>,
  focus: Focus,
  aspects: readonly number[] = CHIP_ASPECTS,
): Range {
  const g = img.grid;
  if (!g || g.data.length !== g.w * g.h || g.w < 3 || g.h < 3) return wholeRange(img.lum);
  const lumGrid: LumGrid = { width: g.w, height: g.h, data: Float32Array.from(g.data) };
  let lo = 1;
  let hi = 0;
  for (const a of aspects) {
    const frame = { x: 0, y: 0, w: a, h: 1 };
    const patch = regionInImage(coverBox(img.width, img.height, frame, focus), frame);
    const all = cellsIn(g, patch);
    if (all.length === 0) continue;
    lo = Math.min(lo, pctile(all, 0.1));
    hi = Math.max(hi, pctile(all, 0.9));
    let busiest: NormRect | null = null;
    let most = -1;
    for (const fx of [0, 0.25, 0.5])
      for (const fy of [0, 0.25, 0.5]) {
        const win = {
          x: patch.x + patch.w * fx,
          y: patch.y + patch.h * fy,
          w: patch.w / 2,
          h: patch.h / 2,
        };
        const b = busyness(lumGrid, [win]);
        if (b > most) [most, busiest] = [b, win];
      }
    const part = busiest ? cellsIn(g, busiest) : [];
    if (part.length) {
      lo = Math.min(lo, pctile(part, 0.05));
      hi = Math.max(hi, pctile(part, 0.95));
    }
  }
  return lo <= hi ? { lo, hi } : wholeRange(img.lum);
}

/** A gray pixel of luminance `lum` under `tint` at `alpha` (how the browser blends, in sRGB). */
export function blendOver(tint: RGB, alpha: number, lum: number): RGB {
  const g = linearToSrgb(lum) * 255;
  const mix = (c: number) => alpha * c + (1 - alpha) * g;
  return { r: mix(tint.r), g: mix(tint.g), b: mix(tint.b) };
}

/** What text over the picture sits on: the range under the overlay. */
export const overlayBackdrop = (tint: RGB, alpha: number, r: Range): Backdrop => ({
  lo: blendOver(tint, alpha, r.lo),
  hi: blendOver(tint, alpha, r.hi),
});

/** Text color on a calendar's picture events: matched to the theme, or always black or white. */
export type TextChoice = CalendarImage['text'];
export const TEXT_CHOICES: { value: TextChoice; label: string }[] = [
  { value: 'auto', label: 'Auto' },
  { value: 'dark', label: 'Black' },
  { value: 'light', label: 'White' },
];

const toRgb = (hex: string) => hexToRgb(hex) ?? { r: 128, g: 128, b: 128 };

export const IMAGE_LAYOUTS: { value: EventImageLayout; label: string; hint: string }[] = [
  {
    value: 'titlebar',
    label: 'Title bar',
    hint: 'Title on a strip of the calendar color; the picture fills the rest',
  },
  {
    value: 'overlay',
    label: 'Full overlay',
    hint: 'The picture fills the chip under a see-through color',
  },
];

/** How picture titles are colored: the text choice, plus the theme's Event titles role and text style. */
export type TitleOptions = {
  text?: TextChoice;
  layout?: EventImageLayout;
  titles?: TextSetting;
  style?: TextStyle;
};

/**
 * Everything text sits on at this overlay: the veiled picture, and with the Title bar the bar
 * itself (one text color serves both: Swatch can't tell the title line from the others).
 */
function backdropAt(tint: RGB, alpha: number, r: Range, layout: EventImageLayout): Backdrop {
  const veiled = overlayBackdrop(tint, alpha, r);
  return layout === 'titlebar' ? mergeBackdrops([veiled, solidBackdrop(tint)]) : veiled;
}

/** The text color on this backdrop, and how well it reads. */
function inkOn(tintHex: string, b: Backdrop, o: TitleOptions): { ink: string; contrast: number } {
  const text = o.text ?? 'auto';
  if (text === 'light') return { ink: '#ffffff', contrast: backdropContrast(WHITE, b) };
  if (text === 'dark') return { ink: INK, contrast: backdropContrast(toRgb(INK), b) };
  const style = o.style ?? 'tinted';
  const r = resolveRole(
    o.titles ?? { mode: 'auto' },
    tintHex,
    b,
    IMAGE_TEXT_CONTRAST,
    style,
    style === 'tinted' ? 7 : undefined,
  );
  return { ink: r.color, contrast: r.contrast };
}

/**
 * The lightest overlay (0..1, steps of 0.01) that keeps titles at 4.5:1 over `range`. 1 (solid)
 * when even that is not enough.
 */
export function autoOverlay(range: Range, tintHex: string, o: TitleOptions = {}): number {
  const tint = toRgb(tintHex);
  const layout = o.layout ?? 'titlebar';
  // With Auto titles (not Classic), the overlay first looks for a tinted title that passes, so a
  // little more overlay beats falling back to plain black or white.
  const tinted = (o.text ?? 'auto') === 'auto' && o.style !== 'classic';
  const passes = (a: number, needTint: boolean) => {
    const r = inkOn(tintHex, backdropAt(tint, a, range, layout), o);
    return r.contrast >= IMAGE_TEXT_CONTRAST && (!needTint || !PURE.includes(r.ink));
  };
  for (const needTint of tinted ? [true, false] : [false])
    for (let i = 0; i <= 100; i++) if (passes(i / 100, needTint)) return i / 100;
  return 1;
}

const PURE = ['#ffffff', '#000000'];

export type ImageLook = {
  /** Text color on chips that show the picture. */
  ink: string;
  /** Worst title contrast on them. */
  contrast: number;
  /** A faint shadow on the far side from the text (1 px, ~40%), to lift letters off detail. */
  shadow: string;
};

/** The overlay in use: the user's, or (automatic) the lightest that passes here. */
export const overlayFor = (ci: CalendarImage, range: Range, tintHex: string, o: TitleOptions) =>
  ci.overlayAuto ? autoOverlay(range, tintHex, { ...o, text: ci.text }) : ci.overlay;

/** How a calendar's picture events look with this picture crop, tint, overlay and text choice. */
export function imageLook(
  range: Range,
  tintHex: string,
  overlay: number,
  o: TitleOptions = {},
): ImageLook {
  const tint = toRgb(tintHex);
  const { ink, contrast } = inkOn(
    tintHex,
    backdropAt(tint, overlay, range, o.layout ?? 'titlebar'),
    o,
  );
  const light = contrastRatio(toRgb(ink), WHITE) < contrastRatio(toRgb(ink), { r: 0, g: 0, b: 0 });
  return { ink, contrast, shadow: light ? 'rgb(0 0 0 / 0.4)' : 'rgb(255 255 255 / 0.4)' };
}

/**
 * Whether a chip of this size shows the picture: tall chips always; medium ones (36-48 px) only
 * with the Title bar; short (under 45 minutes) and tiny (month view) never: they stay solid color.
 */
export const chipSizesWithImage = (layout: EventImageLayout): ChipSize[] =>
  layout === 'titlebar' ? ['tall', 'medium'] : ['tall'];
export const chipShowsImage = (size: ChipSize, layout: EventImageLayout) =>
  chipSizesWithImage(layout).includes(size);

/** Attribute on an event chip naming its calendar (Google's color, no '#'), set only for calendars with a picture. */
export const CAL_ATTR = 'data-swatch-cal';
export const calAttrValue = (key: string) => key.replace('#', '').toLowerCase();

/** The journal tape strip, kept on top of the picture (see styles/events/journal.css). */
const TAPE =
  'repeating-linear-gradient(90deg, color-mix(in srgb, var(--swatch-c) 75%, transparent) 0 7px, color-mix(in srgb, var(--swatch-c) 45%, transparent) 7px 14px)';

/** Height of the title bar (one line of title plus a little air). */
export const TITLE_BAR = '1.55em';

export type EventImageRule = {
  /** Calendar key (Google's color). */
  key: string;
  dataUrl: string;
  focus: Focus;
  /** The calendar's fill color (the palette color; deep and muted in dark mode). */
  tint: string;
  overlay: number;
  layout: EventImageLayout;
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
 * variable, so the data URL appears once per calendar. Chips too small for the picture are left
 * alone: the recolorer's solid fill and tinted title apply.
 */
export function eventImageCss(rule: EventImageRule): string {
  const cal = `[${CAL_ATTR}="${calAttrValue(rule.key)}"]`;
  const sizes: ChipSize[] = chipSizesWithImage(rule.layout);
  /** The chips that show the picture, under `root` (`:root` or `:root[...]`). */
  const chips = (root: string, suffix = '') =>
    sizes.map((z) => `${root} [data-swatch-ev='${z}']${cal}${suffix}`);
  const at = chips(':root').join(', ');
  const veil = rgba(rule.tint, rule.overlay);
  const pos = `${pct(rule.focus[0])} ${pct(rule.focus[1])}`;
  const bar = `linear-gradient(${rule.tint} 0 ${TITLE_BAR}, transparent ${TITLE_BAR})`;
  const titlebar = rule.layout === 'titlebar';
  const layers = `${titlebar ? `${bar}, ` : ''}linear-gradient(${veil}, ${veil}), var(--swatch-img)`;
  const repeat = (v: string) =>
    Array(titlebar ? 3 : 2)
      .fill(v)
      .join(', ');
  return [
    `:root [data-swatch-ev]${cal} { --swatch-img: url("${rule.dataUrl}"); }`,
    // Inside the border (Outline keeps its colored border and stripe around the picture).
    `${at} { background-image: ${layers} !important; background-size: ${repeat('cover')} !important;` +
      ` background-position: ${repeat(pos)} !important; background-repeat: no-repeat !important;` +
      ` background-origin: padding-box !important; background-clip: padding-box !important; }`,
    `${[...chips(':root'), ...chips(':root', ' *')].join(', ')}` +
      ` { color: ${rule.look.ink} !important; text-shadow: 0 0 1px ${rule.look.shadow} !important; }`,
    // Journal: the tape strip stays on top.
    `${chips(":root[data-swatch-style='journal']").join(', ')} { background-image: ${TAPE}, ${layers} !important;` +
      ` background-size: 100% 5px, ${repeat('cover')} !important;` +
      ` background-position: top left, ${repeat(pos)} !important; }`,
  ].join('\n');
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

/** A new calendar picture setting with the overlay at 4.5:1 on the part chips show. */
export function newCalendarImage(
  imageKey: string,
  img: Pick<StoredEventImage, 'lum' | 'grid' | 'width' | 'height'>,
  tintHex: string,
  o: TitleOptions = {},
  focus: Focus = [0.5, 0.5],
): CalendarImage {
  const overlay = autoOverlay(patchRange(img, focus), tintHex, o);
  return { imageKey, focus, overlay, overlayAuto: true, text: 'auto' };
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

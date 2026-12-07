/** The Theme type, its defaults, and `normalizeTheme` which turns untrusted stored data into a valid Theme. */
import type { Focus } from './cover';

export const PLACEMENTS = ['grid', 'page', 'peek', 'frame'] as const;
export const HARMONY_MODES = ['match', 'analogous', 'complementary', 'triadic'] as const;
export const MOODS = ['vivid', 'muted', 'pastel', 'dark'] as const;
export const EVENT_STYLES = ['default', 'pill', 'outline', 'frosted', 'journal'] as const;

/**
 * Text and accent roles: each kind of text Swatch colors (see textColors.ts).
 * headings: month title, dates · labels: time labels, mini calendar, calendar list, buttons ·
 * secondary: muted labels · icons · lines: grid lines, dividers · accents: today marker,
 * current-time line, buttons, selection · eventTitles: titles on event fills and title bars.
 */
export const TEXT_ROLES = [
  'headings',
  'labels',
  'secondary',
  'icons',
  'lines',
  'accents',
  'eventTitles',
] as const;
/** Ready-made text styles: tinted to match (default), black/white, high contrast, softest passing. */
export const TEXT_STYLES = ['tinted', 'classic', 'high', 'soft'] as const;
export const LABEL_BACKDROPS = ['auto', 'on', 'off'] as const;
export const EVENT_IMAGE_LAYOUTS = ['titlebar', 'overlay'] as const;

/** Parts of the page that get their own backing (see backing.ts for where each one is). */
export const REGIONS = ['topbar', 'sidebar', 'headers', 'grid'] as const;

export type Placement = (typeof PLACEMENTS)[number];
export type Region = (typeof REGIONS)[number];
export type HarmonyMode = (typeof HARMONY_MODES)[number];
export type Mood = (typeof MOODS)[number];
export type EventStyle = (typeof EVENT_STYLES)[number];
export type TextRole = (typeof TEXT_ROLES)[number];
export type TextStyle = (typeof TEXT_STYLES)[number];
export type LabelBackdrops = (typeof LABEL_BACKDROPS)[number];
export type EventImageLayout = (typeof EVENT_IMAGE_LAYOUTS)[number];

/**
 * One text role's color: 'auto' follows the text style; 'manual' uses `color`, but only if it
 * passes its contrast target or the user chose "Keep anyway".
 */
export type TextSetting = { mode: 'auto' | 'manual'; color?: string; keepAnyway?: boolean };

/**
 * A layer between the photo and the page in one region, so text stays readable there.
 * `color` is 'auto' (the page's own light or dark color) or a hex color.
 */
export type Backing = {
  color: 'auto' | string;
  /** 0 = the photo shows fully, 1 = solid. */
  opacity: number;
  /** When true the content script picks the opacity for 4.5:1 text contrast. */
  auto: boolean;
};

export type Background = {
  /** Key of the photo in chrome.storage.local (`bg:<id>`). */
  imageKey?: string;
  /** Point of the photo kept in view, as fractions [x, y]. */
  focus: Focus;
  /** Backing per region (only regions where the placement shows the photo use theirs). */
  backing: Record<Region, Backing>;
  /** "Same for all regions": the editor edits all four together. */
  backingSame: boolean;
  /** Blur in CSS pixels. */
  blur: number;
  /** When true the content script picks the blur from how busy the photo is. */
  blurAuto: boolean;
  placement: Placement;
};

/** A picture inside every event of one calendar. */
export type CalendarImage = {
  /** Key of the picture in chrome.storage.local (`img:<id>`). */
  imageKey: string;
  /** Point of the picture kept in view, as fractions [x, y]. */
  focus: Focus;
  /** Opacity of the overlay tinted with the calendar's color (0..1), when set by hand. */
  overlay: number;
  /**
   * The overlay is worked out for 4.5:1 wherever it is shown (light or dark mode, either layout).
   * Themes from before this setting existed read as automatic.
   */
  overlayAuto: boolean;
  /** Title color: 'auto' matches the theme for contrast; 'dark' and 'light' force black or white. */
  text: 'auto' | 'dark' | 'light';
};

export type Theme = {
  name: string;
  background: Background | null;
  harmony: HarmonyMode;
  mood: Mood;
  /** The picture's main colors (biggest area first): what the harmony engine starts from. */
  extracted: { hex: string; share: number }[];
  /** Hex colors, 5–8: the harmony engine's output (or the extracted colors before Phase 4). */
  palette: string[];
  /** Palette slots kept when the mode, mood or reshuffle changes the rest. */
  locked: number[];
  /** Reshuffle number: 0 is the plain palette, others are reshuffled versions. */
  variant: number;
  /** Warn about colors that look alike with a color vision deficiency. */
  colorblindCheck: boolean;
  roles: { tint: string; surface: string; accent: string };
  /** Google's color -> palette color. */
  calendarColors: Record<string, string>;
  /** Google's color -> a picture shown in that calendar's events (calendars not listed use color). */
  calendarImages: Record<string, CalendarImage>;
  eventStyle: EventStyle;
  /** Text and accent colors, per role. */
  text: Record<TextRole, TextSetting>;
  textStyle: TextStyle;
  /** Frosted pills behind labels over the photo ('auto': on for busy photos). */
  labelBackdrops: LabelBackdrops;
  /** Event pictures: title on a colored strip at the top, or the whole chip under an overlay. */
  eventImageLayout: EventImageLayout;
};

export const autoText = (): Record<TextRole, TextSetting> =>
  Object.fromEntries(TEXT_ROLES.map((r) => [r, { mode: 'auto' }])) as Record<TextRole, TextSetting>;

export const LIMITS = { blurMax: 20 } as const;

export const DEFAULT_BACKING: Backing = { color: 'auto', opacity: 0.35, auto: true };

/** The same backing in every region. */
export const backingForAll = (b: Backing): Record<Region, Backing> =>
  Object.fromEntries(REGIONS.map((r) => [r, { ...b }])) as Record<Region, Backing>;

export const DEFAULT_BACKGROUND: Background = {
  focus: [0.5, 0.5],
  backing: backingForAll(DEFAULT_BACKING),
  backingSame: true,
  blur: 4,
  blurAuto: true,
  placement: 'grid',
};

export const DEFAULT_THEME: Theme = {
  name: 'My theme',
  background: null,
  harmony: 'match',
  mood: 'vivid',
  extracted: [],
  palette: [],
  locked: [],
  variant: 0,
  colorblindCheck: false,
  roles: { tint: '#ffffff', surface: '#ffffff', accent: '#1a73e8' },
  calendarColors: {},
  calendarImages: {},
  eventStyle: 'default',
  text: autoText(),
  textStyle: 'tinted',
  labelBackdrops: 'auto',
  eventImageLayout: 'titlebar',
};

const isObj = (v: unknown): v is Record<string, unknown> =>
  typeof v === 'object' && v !== null && !Array.isArray(v);
const HEX = /^#[0-9a-f]{6}$/i;
const num = (v: unknown, lo: number, hi: number, fallback: number) =>
  typeof v === 'number' && Number.isFinite(v) ? Math.min(hi, Math.max(lo, v)) : fallback;
const oneOf = <T extends string>(v: unknown, options: readonly T[], fallback: T): T =>
  options.includes(v as T) ? (v as T) : fallback;
const hex = (v: unknown, fallback: string) =>
  typeof v === 'string' && HEX.test(v) ? v.toLowerCase() : fallback;

function normalizeBacking(raw: unknown, fallback: Backing): Backing {
  if (!isObj(raw)) return { ...fallback };
  return {
    color: raw.color === 'auto' ? 'auto' : hex(raw.color, fallback.color),
    opacity: num(raw.opacity, 0, 1, fallback.opacity),
    auto: typeof raw.auto === 'boolean' ? raw.auto : fallback.auto,
  };
}

export function normalizeBackground(raw: unknown): Background | null {
  if (!isObj(raw)) return null;
  const d = DEFAULT_BACKGROUND;
  const f = Array.isArray(raw.focus) ? raw.focus : [];
  // Themes saved before per-region backing had one `dim` (and one `auto` for dim and blur).
  const oldAuto = typeof raw.auto === 'boolean' ? raw.auto : undefined;
  const fallback: Backing = {
    color: 'auto',
    opacity: num(raw.dim, 0, 1, DEFAULT_BACKING.opacity),
    auto: oldAuto ?? DEFAULT_BACKING.auto,
  };
  const backingRaw = isObj(raw.backing) ? raw.backing : {};
  const bg: Background = {
    focus: [num(f[0], 0, 1, d.focus[0]), num(f[1], 0, 1, d.focus[1])],
    backing: Object.fromEntries(
      REGIONS.map((r) => [r, normalizeBacking(backingRaw[r], fallback)]),
    ) as Record<Region, Backing>,
    backingSame: typeof raw.backingSame === 'boolean' ? raw.backingSame : d.backingSame,
    blur: num(raw.blur, 0, LIMITS.blurMax, d.blur),
    blurAuto: typeof raw.blurAuto === 'boolean' ? raw.blurAuto : (oldAuto ?? d.blurAuto),
    placement: oneOf(raw.placement, PLACEMENTS, d.placement),
  };
  if (typeof raw.imageKey === 'string' && raw.imageKey.startsWith('bg:'))
    bg.imageKey = raw.imageKey;
  return bg;
}

/** Turns anything read from storage into a valid Theme, falling back to defaults field by field. */
export function normalizeTheme(raw: unknown): Theme {
  const d = DEFAULT_THEME;
  if (!isObj(raw)) return structuredClone(d);
  const roles = isObj(raw.roles) ? raw.roles : {};
  const calendarColors: Record<string, string> = {};
  if (isObj(raw.calendarColors)) {
    for (const [k, v] of Object.entries(raw.calendarColors)) {
      if (HEX.test(k) && typeof v === 'string' && HEX.test(v))
        calendarColors[k.toLowerCase()] = v.toLowerCase();
    }
  }
  const calendarImages: Record<string, CalendarImage> = {};
  if (isObj(raw.calendarImages)) {
    for (const [k, v] of Object.entries(raw.calendarImages)) {
      if (!HEX.test(k) || !isObj(v)) continue;
      if (typeof v.imageKey !== 'string' || !v.imageKey.startsWith('img:')) continue;
      const f = Array.isArray(v.focus) ? v.focus : [];
      calendarImages[k.toLowerCase()] = {
        imageKey: v.imageKey,
        focus: [num(f[0], 0, 1, 0.5), num(f[1], 0, 1, 0.5)],
        overlay: num(v.overlay, 0, 1, 0.5),
        overlayAuto: typeof v.overlayAuto === 'boolean' ? v.overlayAuto : true,
        text: oneOf(v.text, ['auto', 'dark', 'light'] as const, 'auto'),
      };
    }
  }
  // Themes from before text roles: every role automatic, "Tinted to match".
  const textRaw = isObj(raw.text) ? raw.text : {};
  const text = autoText();
  for (const r of TEXT_ROLES) {
    const v = textRaw[r];
    if (!isObj(v) || v.mode !== 'manual' || typeof v.color !== 'string' || !HEX.test(v.color))
      continue;
    text[r] = { mode: 'manual', color: v.color.toLowerCase() };
    if (v.keepAnyway === true) text[r].keepAnyway = true;
  }
  return {
    name: typeof raw.name === 'string' && raw.name.trim() ? raw.name.slice(0, 60) : d.name,
    background: normalizeBackground(raw.background),
    harmony: oneOf(raw.harmony, HARMONY_MODES, d.harmony),
    mood: oneOf(raw.mood, MOODS, d.mood),
    extracted: Array.isArray(raw.extracted)
      ? raw.extracted
          .filter(
            (e): e is { hex: string; share: number } =>
              isObj(e) && typeof e.hex === 'string' && HEX.test(e.hex),
          )
          .slice(0, 8)
          .map((e) => ({ hex: e.hex.toLowerCase(), share: num(e.share, 0, 1, 0) }))
      : [],
    locked: Array.isArray(raw.locked)
      ? [
          ...new Set(raw.locked.filter((i): i is number => Number.isInteger(i) && i >= 0 && i < 8)),
        ].sort((a, b) => a - b)
      : [],
    variant: Number.isInteger(raw.variant) ? num(raw.variant, 0, 0xffffff, 0) : 0,
    colorblindCheck: raw.colorblindCheck === true,
    palette: Array.isArray(raw.palette)
      ? raw.palette
          .filter((c): c is string => typeof c === 'string' && HEX.test(c))
          .slice(0, 8)
          .map((c) => c.toLowerCase())
      : [],
    roles: {
      tint: hex(roles.tint, d.roles.tint),
      surface: hex(roles.surface, d.roles.surface),
      accent: hex(roles.accent, d.roles.accent),
    },
    calendarColors,
    calendarImages,
    eventStyle: oneOf(raw.eventStyle, EVENT_STYLES, d.eventStyle),
    text,
    textStyle: oneOf(raw.textStyle, TEXT_STYLES, d.textStyle),
    labelBackdrops: oneOf(raw.labelBackdrops, LABEL_BACKDROPS, d.labelBackdrops),
    eventImageLayout: oneOf(raw.eventImageLayout, EVENT_IMAGE_LAYOUTS, d.eventImageLayout),
  };
}

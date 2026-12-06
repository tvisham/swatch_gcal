/** The Theme type, its defaults, and `normalizeTheme` which turns untrusted stored data into a valid Theme. */
import type { Focus } from './cover';

export const PLACEMENTS = ['grid', 'page', 'peek', 'frame'] as const;
export const HARMONY_MODES = ['match', 'analogous', 'complementary', 'triadic'] as const;
export const MOODS = ['vivid', 'muted', 'pastel', 'dark'] as const;
export const EVENT_STYLES = [
  'default',
  'pill',
  'outline',
  'frosted',
  'sticker',
  'journal',
] as const;

export type Placement = (typeof PLACEMENTS)[number];
export type HarmonyMode = (typeof HARMONY_MODES)[number];
export type Mood = (typeof MOODS)[number];
export type EventStyle = (typeof EVENT_STYLES)[number];

export type Background = {
  /** Key of the photo in chrome.storage.local (`bg:<id>`). */
  imageKey?: string;
  /** Point of the photo kept in view, as fractions [x, y]. */
  focus: Focus;
  /** Opacity (0–1) of the page-colored veil over the photo. */
  dim: number;
  /** Blur in CSS pixels. */
  blur: number;
  placement: Placement;
  /** When true the content script measures the photo and picks dim and blur itself. */
  auto: boolean;
};

export type Theme = {
  name: string;
  background: Background | null;
  harmony: HarmonyMode;
  mood: Mood;
  /** Hex colors, 5–8 once Phase 2 fills it in. */
  palette: string[];
  roles: { tint: string; surface: string; accent: string };
  /** Google's color -> palette color. */
  calendarColors: Record<string, string>;
  eventStyle: EventStyle;
};

export const LIMITS = { dimMax: 0.95, blurMax: 20 } as const;

export const DEFAULT_BACKGROUND: Background = {
  focus: [0.5, 0.5],
  dim: 0.35,
  blur: 4,
  placement: 'grid',
  auto: true,
};

export const DEFAULT_THEME: Theme = {
  name: 'My theme',
  background: null,
  harmony: 'match',
  mood: 'vivid',
  palette: [],
  roles: { tint: '#ffffff', surface: '#ffffff', accent: '#1a73e8' },
  calendarColors: {},
  eventStyle: 'default',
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

export function normalizeBackground(raw: unknown): Background | null {
  if (!isObj(raw)) return null;
  const d = DEFAULT_BACKGROUND;
  const f = Array.isArray(raw.focus) ? raw.focus : [];
  const bg: Background = {
    focus: [num(f[0], 0, 1, d.focus[0]), num(f[1], 0, 1, d.focus[1])],
    dim: num(raw.dim, 0, LIMITS.dimMax, d.dim),
    blur: num(raw.blur, 0, LIMITS.blurMax, d.blur),
    placement: oneOf(raw.placement, PLACEMENTS, d.placement),
    auto: typeof raw.auto === 'boolean' ? raw.auto : d.auto,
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
  return {
    name: typeof raw.name === 'string' && raw.name.trim() ? raw.name.slice(0, 60) : d.name,
    background: normalizeBackground(raw.background),
    harmony: oneOf(raw.harmony, HARMONY_MODES, d.harmony),
    mood: oneOf(raw.mood, MOODS, d.mood),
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
    eventStyle: oneOf(raw.eventStyle, EVENT_STYLES, d.eventStyle),
  };
}

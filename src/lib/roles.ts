/**
 * Roles: how the palette themes Google's own interface, beyond the events.
 * - accent: Google's UI blues (today marker, selected day, buttons, links)
 * - tint: the page background around the calendar (top bar, sidebar)
 * - surface: the panels (the calendar card)
 * Each Google color keeps its lightness and takes the role color's hue, so a light selection blue
 * stays light, a dark button stays dark, and both light and dark mode keep working.
 */
import { hexToRgb, lchToRgb, rgbToLch, toGamut, type RGB } from './color';
import { DEFAULT_THEME, type Theme } from './theme';

export type Roles = Theme['roles'];
export type RoleKind = keyof Roles;

/**
 * Google Calendar's 11 event colors. Always treated as calendar colors, never as interface
 * accents (Peacock, Blueberry and Lavender sit in the same hue range as Google's UI blues).
 */
export const GOOGLE_EVENT_COLORS = [
  '#d50000', // Tomato
  '#e67c73', // Flamingo
  '#f4511e', // Tangerine
  '#f6bf26', // Banana
  '#33b679', // Sage
  '#0b8043', // Basil
  '#039be5', // Peacock
  '#3f51b5', // Blueberry
  '#7986cb', // Lavender
  '#8e24aa', // Grape
  '#616161', // Graphite
] as const;

/** Google's interface blues: hue 240–300 in LCh with some color (light selection tints included). */
export function isAccentLike(rgb: RGB): boolean {
  const { C, h } = rgbToLch(rgb);
  return C >= 7 && h >= 240 && h <= 300;
}

const maxBy = <T>(items: T[], score: (t: T) => number): T =>
  items.reduce((best, t) => (score(t) > score(best) ? t : best));

/**
 * Roles picked from a palette (biggest area first):
 * accent = the most colorful mid-lightness color, tint = the dominant color,
 * surface = the lightest color.
 */
export function deriveRoles(palette: string[]): Roles {
  const colors = palette
    .map((hex) => ({ hex, rgb: hexToRgb(hex) }))
    .filter((c): c is { hex: string; rgb: RGB } => c.rgb !== null)
    .map((c) => ({ hex: c.hex, ...rgbToLch(c.rgb) }));
  if (colors.length === 0) return { ...DEFAULT_THEME.roles };
  return {
    accent: maxBy(colors, (c) => c.C - Math.abs(c.L - 50) * 0.6).hex,
    tint: colors[0].hex,
    surface: maxBy(colors, (c) => c.L).hex,
  };
}

const sameRoles = (a: Roles, b: Roles) =>
  a.tint === b.tint && a.surface === b.surface && a.accent === b.accent;

/** The theme's roles, or roles derived from its palette if they were never set. */
export function effectiveRoles(theme: Pick<Theme, 'roles' | 'palette'>): Roles {
  return theme.palette.length > 0 && sameRoles(theme.roles, DEFAULT_THEME.roles)
    ? deriveRoles(theme.palette)
    : theme.roles;
}

/** Most chroma a tint or surface may take, so the page stays calm. */
const NEUTRAL_CHROMA = { tint: 12, surface: 6 } as const;
/**
 * Dark mode carries more: a deep tone of the palette (dark rose for a pink photo) instead of a
 * near-black that looks like a different theme next to a colorful photo.
 */
const DARK_CHROMA = { tint: 16, surface: 13 } as const;
/** Google colors darker than this are dark-mode surfaces. */
const DARK_L = 30;
/** Google's strongest UI blue has about this chroma; accents scale relative to it. */
const GOOGLE_ACCENT_CHROMA = 65;

/** Google's color recolored to a role: same lightness, the role's hue, a fitting chroma. */
export function rehue(original: RGB, roleHex: string, kind: RoleKind): RGB {
  const o = rgbToLch(original);
  const role = rgbToLch(hexToRgb(roleHex) ?? original);
  let { L } = o;
  let C: number;
  if (kind === 'accent') {
    // Keep Google's light/strong blues light/strong: scale their chroma by how colorful the accent is.
    C = o.C * Math.min(1.4, role.C / GOOGLE_ACCENT_CHROMA);
  } else {
    C = Math.min(role.C, (L < DARK_L ? DARK_CHROMA : NEUTRAL_CHROMA)[kind]);
    if (L > 98.5) L = 98.5; // pure white cannot carry any tint
  }
  return lchToRgb(toGamut({ L, C, h: role.h }));
}

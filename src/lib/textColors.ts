/**
 * Text and accent colors that match the theme and stay readable.
 *
 * Every role keeps a hue from the palette and only moves lightness (and chroma, within limits) in
 * LCh until it reaches its contrast target against what is actually behind it: light tinted text
 * on dark backgrounds (a blush like #f7e6ea), dark tinted text on light ones (a deep rose like
 * #3b1f27). Plain black or white only with the Classic style or when chosen by hand.
 *
 * "Behind it" is a `Backdrop`: the darkest and lightest colors the text may sit on (a photo under a
 * veil spans a range; a panel is one color). Text must pass against both ends.
 */
import {
  BLACK,
  contrastRatio,
  hexToRgb,
  lchToRgb,
  relativeLuminance,
  rgbToHex,
  rgbToLch,
  toGamut,
  WHITE,
  type RGB,
} from './color';
import { effectiveRoles } from './roles';
import type { Scheme } from './surface';
import type { TextRole, TextSetting, TextStyle, Theme } from './theme';

export const ROLE_INFO: Record<TextRole, { label: string; hint: string; target: number }> = {
  headings: { label: 'Headings', hint: 'Month title, dates (18 px and up)', target: 3 },
  labels: {
    label: 'Labels',
    hint: 'Day names, time labels, mini calendar, calendar list, buttons',
    target: 4.5,
  },
  secondary: {
    label: 'Secondary text',
    hint: 'Muted labels, time zone, week numbers',
    target: 4.5,
  },
  icons: { label: 'Icons', hint: 'Top bar and sidebar icons', target: 3 },
  lines: { label: 'Lines', hint: 'Grid lines and dividers', target: 3 },
  accents: {
    label: 'Accents',
    hint: 'Today marker, current-time line, Create and Today, selection, checkboxes',
    target: 3,
  },
  eventTitles: {
    label: 'Event titles',
    hint: 'On event fills and picture title bars',
    target: 4.5,
  },
};

export const TEXT_STYLE_INFO: Record<TextStyle, { label: string; hint: string }> = {
  tinted: { label: 'Tinted to match', hint: 'Palette hues, comfortably readable' },
  classic: { label: 'Classic', hint: 'Black and white' },
  high: { label: 'High contrast', hint: 'As far from the background as possible' },
  soft: { label: 'Soft', hint: 'The gentlest shade that still passes' },
};

/** What text sits on: the darkest and lightest colors behind it. */
export type Backdrop = { lo: RGB; hi: RGB };

export const solidBackdrop = (c: RGB): Backdrop => ({ lo: c, hi: c });

/** The lowest contrast `c` gets anywhere on the backdrop. */
export const backdropContrast = (c: RGB, b: Backdrop) =>
  Math.min(contrastRatio(c, b.lo), contrastRatio(c, b.hi));

/** One backdrop covering all of `list` (its darkest and lightest ends). */
export function mergeBackdrops(list: Backdrop[]): Backdrop {
  if (list.length === 0) return solidBackdrop(WHITE);
  const lum = relativeLuminance;
  let lo = list[0].lo;
  let hi = list[0].hi;
  for (const b of list) {
    if (lum(b.lo) < lum(lo)) lo = b.lo;
    if (lum(b.hi) > lum(hi)) hi = b.hi;
  }
  return { lo, hi };
}

/** Light text for dark backdrops, dark text for light ones: whichever can reach more contrast. */
export function textPolarity(b: Backdrop): 'light' | 'dark' {
  return backdropContrast(WHITE, b) >= backdropContrast(BLACK, b) ? 'light' : 'dark';
}

/** The hue of `hex` at lightness `L`, chroma at most `maxC` (brought into sRGB, hue kept). */
export function shadeAt(hex: string, L: number, maxC: number): RGB {
  const lch = rgbToLch(hexToRgb(hex) ?? WHITE);
  return lchToRgb(toGamut({ L, C: Math.min(lch.C, maxC), h: lch.h }));
}

/** Most chroma for tinted text: light text stays a whisper of color, dark text can carry more. */
const TEXT_CHROMA = { light: 10, dark: 20, high: 6 } as const;

/**
 * How much contrast each style aims for, given the role's minimum: Soft the minimum, Tinted a
 * comfortable margin (light text like #f7e6ea on dark, deep text like #3b1f27 on light), High
 * contrast as far as it goes.
 */
const aimFor = (style: TextStyle, target: number) =>
  style === 'soft' ? target : style === 'high' ? 15 : Math.max(11, target);

export type Shade = { color: string; contrast: number };

/** A color as it will be written (hex), with its contrast measured after rounding. */
function shade(c: RGB, backdrop: Backdrop): Shade {
  const color = rgbToHex(c);
  return { color, contrast: backdropContrast(hexToRgb(color)!, backdrop) };
}

const PURE = { light: '#ffffff', dark: '#000000' } as const;

/**
 * The role color for a hue on a backdrop, in a text style. Starts at mid lightness and moves away
 * from the backdrop: the first shade that reaches the style's aim wins, so Soft gets the gentlest
 * passing shade and Tinted keeps some margin. If nothing reaches the aim, the most contrasting
 * shade; if even that misses the target, plain black or white.
 */
export function autoShade(
  hueHex: string,
  backdrop: Backdrop,
  target: number,
  style: TextStyle,
  aimAt?: number,
): Shade {
  const polarity = textPolarity(backdrop);
  const pure = hexToRgb(PURE[polarity])!;
  if (style === 'classic')
    return { color: PURE[polarity], contrast: backdropContrast(pure, backdrop) };
  const maxC = style === 'high' ? TEXT_CHROMA.high : TEXT_CHROMA[polarity];
  // Where even plain black or white can't reach the aim (a mid-tone fill), aim a little below
  // their best, so the text keeps a visible tint instead of turning plain.
  const best0 = backdropContrast(pure, backdrop);
  const aim = Math.min(aimAt ?? aimFor(style, target), Math.max(target, best0 * 0.85));
  let best: Shade | null = null;
  for (let i = 0; i <= 49; i++) {
    const L = polarity === 'light' ? 50 + i : 50 - i;
    const sh = shade(shadeAt(hueHex, L, maxC), backdrop);
    if (sh.contrast >= aim) return sh;
    if (!best || sh.contrast > best.contrast) best = sh;
  }
  if (best && best.contrast >= target) return best;
  return { color: PURE[polarity], contrast: backdropContrast(pure, backdrop) };
}

/**
 * "Make readable": the nearest shade of `hex` that reaches `target` on the backdrop, changing
 * lightness only (hue and chroma kept as far as sRGB allows). Null if no lightness passes.
 */
export function makeReadable(hex: string, backdrop: Backdrop, target: number): Shade | null {
  const rgb = hexToRgb(hex);
  if (!rgb) return null;
  if (backdropContrast(rgb, backdrop) >= target)
    return { color: hex, contrast: backdropContrast(rgb, backdrop) };
  const { L, C, h } = rgbToLch(rgb);
  for (let d = 0.5; d <= 100; d += 0.5) {
    for (const l of [L + d, L - d]) {
      if (l < 0 || l > 100) continue;
      const sh = shade(lchToRgb(toGamut({ L: l, C, h })), backdrop);
      if (sh.contrast >= target) return sh;
    }
  }
  return null;
}

/** The hue text roles take: the tint (the photo's main color), or the accent if the tint is grey. */
export function textHue(theme: Pick<Theme, 'roles' | 'palette'>): string {
  const roles = effectiveRoles(theme);
  const tint = hexToRgb(roles.tint);
  return tint && rgbToLch(tint).C >= 6 ? roles.tint : roles.accent;
}

export type ResolvedText = Shade & {
  target: number;
  pass: boolean;
  /** The user's own color is in use. */
  manual: boolean;
  /** The user's color fails and was not applied (the automatic one is used instead). */
  blocked: boolean;
  /** The user's color fails but "Keep anyway" was chosen. */
  kept: boolean;
  /** The automatic color, for "Make readable" and comparisons. */
  auto: Shade;
};

/** One role's color: the user's (if it passes, or they kept it), else the automatic one. */
export function resolveRole(
  setting: TextSetting,
  hueHex: string,
  backdrop: Backdrop,
  target: number,
  style: TextStyle,
  aimAt?: number,
): ResolvedText {
  const auto = autoShade(hueHex, backdrop, target, style, aimAt);
  const base = { target, auto, manual: false, blocked: false, kept: false };
  const own = setting.mode === 'manual' && setting.color ? hexToRgb(setting.color) : null;
  if (own) {
    const contrast = backdropContrast(own, backdrop);
    const pass = contrast >= target;
    if (pass || setting.keepAnyway)
      return { ...base, color: setting.color!, contrast, pass, manual: true, kept: !pass };
    return { ...base, ...auto, pass: auto.contrast >= target, blocked: true };
  }
  return { ...base, ...auto, pass: auto.contrast >= target };
}

/**
 * Accents keep the theme's accent color, moved in lightness only as far as needed to stand out
 * 3:1 from the backdrop.
 */
export function accentShade(accentHex: string, backdrop: Backdrop, style: TextStyle): Shade {
  const t = ROLE_INFO.accents.target;
  if (style === 'classic')
    return makeReadable(accentHex, backdrop, t) ?? autoShade(accentHex, backdrop, t, style);
  return (
    makeReadable(accentHex, backdrop, style === 'high' ? 4.5 : t) ??
    autoShade(accentHex, backdrop, t, style)
  );
}

const LINE_AIM: Record<TextStyle, number> = { tinted: 3.2, soft: 3, high: 4.5, classic: 3 };

/** Every role's color for a theme on a backdrop (event titles: see eventTitleShade). */
export function resolveTextColors(
  theme: Pick<Theme, 'roles' | 'palette' | 'text' | 'textStyle'>,
  backdrop: Backdrop,
): Record<TextRole, ResolvedText> {
  const hue = textHue(theme);
  const accent = effectiveRoles(theme).accent;
  const out = {} as Record<TextRole, ResolvedText>;
  for (const role of Object.keys(ROLE_INFO) as TextRole[]) {
    const target = ROLE_INFO[role].target;
    // Lines stay quiet: just their 3:1 (a little more with High contrast), never the text margin.
    const aim =
      role === 'lines' && theme.textStyle !== 'classic' ? LINE_AIM[theme.textStyle] : undefined;
    const resolved = resolveRole(
      theme.text[role],
      role === 'accents' ? accent : hue,
      backdrop,
      target,
      theme.textStyle,
      aim,
    );
    if (role === 'accents' && !resolved.manual) {
      const a = accentShade(accent, backdrop, theme.textStyle);
      out[role] = { ...resolved, ...a, pass: a.contrast >= target, auto: a };
    } else out[role] = resolved;
  }
  return out;
}

/**
 * An event title's color on a fill of `fillHex`, in the calendar's own hue. Tinted titles aim for
 * 7:1 rather than the labels' margin: on a mid-tone fill that keeps them visibly colored instead of
 * nearly black or white.
 */
export function eventTitleShade(
  fillHex: string,
  setting: TextSetting,
  style: TextStyle,
): ResolvedText {
  const fill = hexToRgb(fillHex) ?? WHITE;
  const aim = style === 'tinted' ? TITLE_AIM : undefined;
  return resolveRole(
    setting,
    fillHex,
    solidBackdrop(fill),
    ROLE_INFO.eventTitles.target,
    style,
    aim,
  );
}
const TITLE_AIM = 7;

// ---- Surfaces --------------------------------------------------------------------------------

/**
 * A palette-derived surface: a deep tone of the hue in dark mode (dark rose for a pink photo), a
 * light tint in light mode. Used for automatic veils, so the page never turns plain black or white.
 * `kind`: 'frame' (top bar and sidebar) sits a little apart from 'panel' (calendar area).
 */
export function paletteSurface(
  hueHex: string,
  polarity: 'light' | 'dark',
  kind: 'panel' | 'frame' = 'panel',
): RGB {
  return polarity === 'dark'
    ? shadeAt(hueHex, kind === 'frame' ? 11 : 15, 14)
    : shadeAt(hueHex, kind === 'frame' ? 94 : 97, 8);
}

/**
 * Event fills in dark mode: the palette color darker and muted, so light tinted titles read on it
 * (instead of light pastel chips with dark text).
 */
export function darkEventFill(hex: string): string {
  const rgb = hexToRgb(hex);
  if (!rgb) return hex;
  const { L, C, h } = rgbToLch(rgb);
  const L2 = Math.min(32, Math.max(24, L * 0.45));
  return rgbToHex(lchToRgb(toGamut({ L: L2, C: C * 0.75, h })));
}

/** The text color the veil is planned against when labels are automatic (a near-extreme tinted shade). */
export function referenceText(hueHex: string, scheme: Scheme): RGB {
  return scheme === 'dark'
    ? shadeAt(hueHex, 92, TEXT_CHROMA.light)
    : shadeAt(hueHex, 18, TEXT_CHROMA.dark);
}

/**
 * The label color the veil is planned against: the user's own label color if they set one, else a
 * near-extreme tinted shade for the scheme (the automatic label color lands close to it).
 */
export function planningText(
  theme: Pick<Theme, 'roles' | 'palette' | 'text'>,
  scheme: Scheme,
): RGB {
  const own = theme.text.labels;
  const rgb = own.mode === 'manual' && own.color ? hexToRgb(own.color) : null;
  return rgb ?? referenceText(textHue(theme), scheme);
}

/**
 * What the veil was planned for: the label color setting, label backdrops and the text hue. A
 * readout measured for a different plan is stale.
 */
export function backingPlanKey(
  theme: Pick<Theme, 'roles' | 'palette' | 'text' | 'labelBackdrops'>,
): string {
  const l = theme.text.labels;
  const own = l.mode === 'manual' && l.color ? l.color : 'auto';
  return `${own}|${theme.labelBackdrops}|${textHue(theme)}`;
}

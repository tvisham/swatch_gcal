/**
 * "Check readability": the pure part of the scan the content script runs on the open calendar.
 * What a piece of text sits on is worked out by stacking the backgrounds under it (see-through
 * ones blend), down to the photo (a range of colors under its veil) or the page.
 */
import { contrastRatio, type RGB, type RGBA } from './color';
import { backdropContrast, ROLE_INFO, type Backdrop } from './textColors';
import type { TextRole } from './theme';

/** Text this size (px) and up counts as large: 3:1 is enough (Headings). */
export const LARGE_TEXT_PX = 18;

/** The contrast a piece of text needs: its role's target, or by size for text Swatch doesn't theme. */
export function textTarget(role: TextRole | null, fontPx: number): number {
  if (role) return ROLE_INFO[role].target;
  return fontPx >= LARGE_TEXT_PX ? 3 : 4.5;
}

const over = (top: RGBA, under: RGB): RGB => ({
  r: top.a * top.r + (1 - top.a) * under.r,
  g: top.a * top.g + (1 - top.a) * under.g,
  b: top.a * top.b + (1 - top.a) * under.b,
});

/**
 * The backdrop under a stack of backgrounds: `layers` from the nearest (just under the text) to
 * the farthest, over `base` (the photo range, or the page color).
 */
export function stackBackdrop(base: Backdrop, layers: RGBA[]): Backdrop {
  let { lo, hi } = base;
  for (let i = layers.length - 1; i >= 0; i--) {
    lo = over(layers[i], lo);
    hi = over(layers[i], hi);
  }
  return { lo, hi };
}

/** How far down the stack is solid: once this opaque, nothing farther shows through. */
export const OPAQUE = 0.99;

/** The worst contrast of a text color (possibly see-through) on a backdrop. */
export function textContrast(text: RGBA, backdrop: Backdrop): number {
  if (text.a >= 0.999) return backdropContrast(text, backdrop);
  return Math.min(
    contrastRatio(over(text, backdrop.lo), backdrop.lo),
    contrastRatio(over(text, backdrop.hi), backdrop.hi),
  );
}

/** Recolor tokens (`data-swatch-rc`) that mean a text role. */
const TOKEN_ROLE: Record<string, TextRole> = {
  xhd: 'headings',
  xlb: 'labels',
  xsc: 'secondary',
  xai: 'accents',
};

/** The text role Swatch gave an element, from its recolor tokens; null if Swatch doesn't theme its text. */
export function roleFromTokens(tokens: string | null, inEvent: boolean): TextRole | null {
  if (inEvent) return 'eventTitles';
  if (!tokens) return null;
  for (const t of tokens.split(/\s+/)) {
    const role = TOKEN_ROLE[t.slice(0, 3)];
    if (role) return role;
  }
  return null;
}

/** One piece of text under its target. */
export type CheckItem = {
  /** The text (shortened). */
  text: string;
  /** Its role, or null for text Swatch doesn't theme. */
  role: TextRole | null;
  /** Where on the page: a region name, plus the calendar for event titles. */
  where: string;
  contrast: number;
  target: number;
  /** Text color and the color behind it (the worse end, for photos), as hex. */
  color: string;
  bg: string;
  /** Over the background photo (so a veil or label backdrops can help). */
  photo: boolean;
  /** Google color key of the event's calendar (event titles only). */
  calendar?: string;
  /** On a calendar picture. */
  image?: boolean;
};

export type CheckResult = {
  /** The request it answers. */
  id: number;
  at: number;
  scheme: 'light' | 'dark';
  /** Pieces of text looked at. */
  scanned: number;
  /** Those under their target, worst first (at most MAX_ITEMS). */
  failing: CheckItem[];
  /** How many failing in all (failing may be cut short). */
  failingCount: number;
};

export const MAX_ITEMS = 60;

/** Shortens text for the list. */
export function snippet(text: string, max = 40): string {
  const t = text.replace(/\s+/g, ' ').trim();
  return t.length > max ? `${t.slice(0, max - 1)}…` : t;
}

/** Sorts worst first, keeping one entry per text+where, and cuts to MAX_ITEMS. */
export function summarize(items: CheckItem[]): { failing: CheckItem[]; failingCount: number } {
  const seen = new Set<string>();
  const unique = items.filter((i) => {
    const k = `${i.text}|${i.where}|${i.role}`;
    if (seen.has(k)) return false;
    seen.add(k);
    return true;
  });
  unique.sort((a, b) => a.contrast / a.target - b.contrast / b.target);
  return { failing: unique.slice(0, MAX_ITEMS), failingCount: unique.length };
}

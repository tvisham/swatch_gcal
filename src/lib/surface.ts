/**
 * Decides which of Google Calendar's painted areas are plain "page surface" (white or near-black
 * panels) that can be made see-through, versus colored things (events, today marker, selection)
 * that must stay as they are.
 */
import { relativeLuminance, type RGB, type RGBA } from './color';

export type Scheme = 'light' | 'dark';

/** Thresholds, tuned against Google's light (#fff, #f8fafd) and dark (#131314, #1f1f1f) surfaces. */
export const SURFACE_RULES = {
  minAlpha: 0.95,
  /** Max spread between the biggest and smallest channel (0–255): surfaces are near-grey. */
  maxChroma: 14,
  /** Light surfaces are at least this bright (rules out grid lines like #dadce0). */
  lightMinLum: 0.86,
  /** Dark surfaces are at most this bright (rules out Google's "Graphite" event color). */
  darkMaxLum: 0.035,
} as const;

export function isSurfaceColor(c: RGBA): boolean {
  if (c.a < SURFACE_RULES.minAlpha) return false;
  if (Math.max(c.r, c.g, c.b) - Math.min(c.r, c.g, c.b) > SURFACE_RULES.maxChroma) return false;
  const l = relativeLuminance(c);
  return l >= SURFACE_RULES.lightMinLum || l <= SURFACE_RULES.darkMaxLum;
}

/** Light or dark page, judged from its surface color. */
export function schemeOf(surface: RGB): Scheme {
  return relativeLuminance(surface) < 0.2 ? 'dark' : 'light';
}

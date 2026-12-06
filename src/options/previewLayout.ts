/**
 * A stand-in Google Calendar layout (1440 × 900) used by the preview, and to estimate auto
 * readability before an open calendar tab reports the real values.
 */
import { hexToRgb, relativeLuminance } from '../lib/color';
import { coverBox, regionInImage, type Box } from '../lib/cover';
import type { StoredImage } from '../lib/image';
import { planPlacement, type PageLayout, type PlacementPlan } from '../lib/placement';
import { autoReadability, regionStats, type LumGrid, type Readability } from '../lib/readability';
import type { Scheme } from '../lib/surface';
import type { Background, Placement } from '../lib/theme';

export const VIEW = { w: 1440, h: 900 } as const;
const SIDEBAR_W = 256;
const HEADER_H = 64;
const GAP = 16;
const DAY_HEADER_H = 96;
const TIME_COL_W = 56;

export const BOXES = {
  page: { x: 0, y: 0, w: VIEW.w, h: VIEW.h },
  main: { x: SIDEBAR_W, y: HEADER_H, w: VIEW.w - SIDEBAR_W - GAP, h: VIEW.h - HEADER_H - GAP },
  grid: {
    x: SIDEBAR_W + TIME_COL_W,
    y: HEADER_H + DAY_HEADER_H,
    w: VIEW.w - SIDEBAR_W - GAP - TIME_COL_W,
    h: VIEW.h - HEADER_H - GAP - DAY_HEADER_H,
  },
} satisfies Record<string, Box>;

/** The stand-in layout: grid = the time grid's empty slots (not the day headers or time labels). */
export const PREVIEW_LAYOUT: PageLayout = {
  viewport: BOXES.page,
  main: BOXES.main,
  timeGrid: BOXES.grid,
};

/** The same plan the content script uses, applied to the stand-in layout. */
export function previewPlan(placement: Placement): PlacementPlan {
  // The stand-in layout always has a calendar area, so this is never null.
  return planPlacement(placement, PREVIEW_LAYOUT)!;
}

/** Box as CSS percentages of the preview frame. */
export function pct(b: Box) {
  return {
    left: `${(b.x / VIEW.w) * 100}%`,
    top: `${(b.y / VIEW.h) * 100}%`,
    width: `${(b.w / VIEW.w) * 100}%`,
    height: `${(b.h / VIEW.h) * 100}%`,
  };
}

/** Google's page colors, close enough for the preview. */
export const PAGE_COLORS = {
  light: {
    surface: '#ffffff',
    frame: '#f8fafd',
    text: '#1f1f1f',
    muted: '#5f6368',
    line: '#dadce0',
  },
  dark: {
    surface: '#1e1f20',
    frame: '#131314',
    text: '#e3e3e3',
    muted: '#9aa0a6',
    line: '#3c4043',
  },
} as const;

export function estimateReadability(
  bg: Background,
  image: StoredImage,
  lum: LumGrid,
  scheme: Scheme,
): Readability {
  const display = coverBox(image.width, image.height, BOXES.page, bg.focus);
  const { measure } = previewPlan(bg.placement);
  const exclude = measure.exclude ? regionInImage(display, measure.exclude) : null;
  const stats = regionStats(lum, regionInImage(display, measure.include), exclude);
  const surfaceLum = relativeLuminance(hexToRgb(PAGE_COLORS[scheme].surface)!);
  return autoReadability(stats, surfaceLum, scheme);
}

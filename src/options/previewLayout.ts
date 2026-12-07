/**
 * A stand-in Google Calendar layout (1440 × 900) used by the preview, and to estimate auto
 * readability before an open calendar tab reports the real values.
 */
import {
  autoBacking,
  PHOTO_REGIONS,
  veilColors,
  veiledBackdrop,
  type BackingReadout,
} from '../lib/backing';
import { hexToRgb, rgbToHex } from '../lib/color';
import type { Box } from '../lib/cover';
import type { StoredImage } from '../lib/image';
import { planPlacement, type PageLayout, type PlacementPlan } from '../lib/placement';
import type { LumGrid } from '../lib/readability';
import type { Scheme } from '../lib/surface';
import {
  mergeBackdrops,
  paletteSurface,
  planningText,
  resolveTextColors,
  solidBackdrop,
  textHue,
  type Backdrop,
} from '../lib/textColors';
import { REGIONS, type Background, type Placement, type Region, type Theme } from '../lib/theme';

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

/** The page's own color in a region: the frame around the calendar, the surface inside it. */
export function pageColorOf(region: Region, scheme: Scheme): string {
  const c = PAGE_COLORS[scheme];
  return region === 'topbar' || region === 'sidebar' ? c.frame : c.surface;
}

/** Backing as drawn: the auto readout plus each region's veil color and the label color planned for. */
export type BackingView = Pick<
  BackingReadout,
  'blur' | 'opacity' | 'busy' | 'range' | 'pill' | 'backdropsOn'
> & { veil: Record<Region, string>; text: string };

/** Auto readability on the stand-in layout, until an open calendar tab reports the real values. */
export function estimateBacking(
  bg: Background,
  image: StoredImage,
  lum: LumGrid,
  scheme: Scheme,
  theme: Pick<Theme, 'roles' | 'palette' | 'text' | 'labelBackdrops'>,
): BackingView {
  const text = planningText(theme, scheme);
  const veil = veilColors(bg, textHue(theme), text);
  const auto = autoBacking(
    lum,
    image,
    bg.focus,
    previewPlan(bg.placement),
    PREVIEW_LAYOUT,
    veil,
    text,
    theme.labelBackdrops,
  );
  return {
    ...auto,
    veil: Object.fromEntries(REGIONS.map((r) => [r, rgbToHex(veil[r])])) as Record<Region, string>,
    text: rgbToHex(text),
  };
}

/**
 * What labels sit on, estimated for the preview: the palette surfaces, and with a photo each
 * photo region's veiled range (with the pill, when label backdrops are on).
 */
export function estimateTextBackdrop(
  theme: Pick<Theme, 'roles' | 'palette'>,
  scheme: Scheme,
  photo: { bg: Background; view: BackingView; shownOpacity: Record<Region, number> } | null,
): Backdrop {
  const hue = textHue(theme);
  const polarity = scheme === 'dark' ? 'dark' : 'light';
  const list = [
    solidBackdrop(paletteSurface(hue, polarity, 'panel')),
    solidBackdrop(paletteSurface(hue, polarity, 'frame')),
  ];
  if (photo) {
    const { bg, view, shownOpacity } = photo;
    for (const r of PHOTO_REGIONS[bg.placement]) {
      const veil = hexToRgb(view.veil[r]) ?? list[0].lo;
      const o = view.backdropsOn ? 1 - (1 - shownOpacity[r]) * (1 - view.pill) : shownOpacity[r];
      list.push(veiledBackdrop(view.range[r], veil, o));
    }
  }
  return mergeBackdrops(list);
}

/** Page colors for the preview as the theme paints them: palette surfaces and the text roles. */
export function previewPage(
  theme: Pick<Theme, 'roles' | 'palette' | 'text' | 'textStyle'>,
  scheme: Scheme,
  bg: Background,
  view: BackingView,
  shownOpacity: Record<Region, number>,
): { surface: string; frame: string; text: string; muted: string; line: string } {
  const hue = textHue(theme);
  const polarity = scheme === 'dark' ? 'dark' : 'light';
  const backdrop = estimateTextBackdrop(theme, scheme, { bg, view, shownOpacity });
  const tx = resolveTextColors(theme, backdrop);
  return {
    surface: rgbToHex(paletteSurface(hue, polarity, 'panel')),
    frame: rgbToHex(paletteSurface(hue, polarity, 'frame')),
    text: tx.labels.color,
    muted: tx.secondary.color,
    line: tx.lines.color,
  };
}

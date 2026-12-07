/**
 * Per-region backing: a color layer between the photo and the page, so the photo stays visible
 * while text stays readable (for example a 70% white backing only under the time grid).
 *
 * Regions come from the boxes the background already finds (no extra page selectors):
 *   topbar   everything above the calendar area
 *   sidebar  everything else outside the calendar area (left sidebar, side panels, edges)
 *   grid     the visible empty time slots (month view: the day squares; schedule view, which
 *            has no time grid: the whole calendar area)
 *   headers  the calendar area minus the time grid: day headers, all-day row, time labels
 *
 * A region only uses its backing where the placement shows the photo; the rest of the page keeps
 * its solid look (Peek shows the photo only in the grid, Frame keeps the grid solid).
 * Used by the content script (real boxes) and the editor preview (stand-in boxes).
 */
import { coverBox, regionInImage, type Box, type Focus } from './cover';
import { intersectBox, type PageLayout, type PlacementPlan } from './placement';
import { blurForBusyness, busyness, BUSY_FOR_BACKDROPS } from './busyness';
import { hexToRgb, relativeLuminance, type RGB } from './color';
import { autoBlur, READABILITY, statsOf, type LumGrid } from './readability';
import { backdropContrast, paletteSurface, type Backdrop } from './textColors';
import {
  REGIONS,
  type Background,
  type LabelBackdrops,
  type Placement,
  type Region,
} from './theme';

export const REGION_LABEL: Record<Region, string> = {
  topbar: 'Top bar',
  sidebar: 'Sidebar',
  headers: 'Day headers',
  grid: 'Time grid',
};

/** Regions whose backing shows, per placement (where the photo is visible). */
export const PHOTO_REGIONS: Record<Placement, Region[]> = {
  page: ['topbar', 'sidebar', 'headers', 'grid'],
  grid: ['headers', 'grid'],
  peek: ['grid'],
  frame: ['topbar', 'sidebar', 'headers'],
};

/** `a` minus `b`, as up to four boxes (above, below, left, right). */
export function subtractBox(a: Box, b: Box | null): Box[] {
  const cut = b && intersectBox(a, b);
  if (!cut) return [a];
  const out: Box[] = [];
  const push = (x: number, y: number, w: number, h: number) => {
    if (w > 0 && h > 0) out.push({ x, y, w, h });
  };
  push(a.x, a.y, a.w, cut.y - a.y); // above
  push(a.x, cut.y + cut.h, a.w, a.y + a.h - cut.y - cut.h); // below
  push(a.x, cut.y, cut.x - a.x, cut.h); // left
  push(cut.x + cut.w, cut.y, a.x + a.w - cut.x - cut.w, cut.h); // right
  return out;
}

/** Each region's boxes on the page. */
export function regionBoxes(layout: PageLayout): Record<Region, Box[]> {
  const { viewport, main, timeGrid } = layout;
  if (!main) return { topbar: [], sidebar: [], headers: [], grid: [viewport] };
  const top = Math.max(0, main.y - viewport.y);
  const below = { x: viewport.x, y: viewport.y + top, w: viewport.w, h: viewport.h - top };
  return {
    topbar: top > 0 ? [{ x: viewport.x, y: viewport.y, w: viewport.w, h: top }] : [],
    sidebar: subtractBox(below, main),
    headers: timeGrid ? subtractBox(main, timeGrid) : [],
    grid: [timeGrid ?? main],
  };
}

/** Where the photo is visible: its clip area, minus the solid plate over it (Frame). */
export function photoVisibleBoxes(plan: PlacementPlan, layout: PageLayout): Box[] {
  return subtractBox(plan.photo ?? layout.viewport, plan.plateOver);
}

export type Veil = { region: Region; box: Box };

/** The backing boxes to draw: each region's boxes, cut to where the photo is visible. */
export function backingBoxes(plan: PlacementPlan, layout: PageLayout): Veil[] {
  const regions = regionBoxes(layout);
  const visible = photoVisibleBoxes(plan, layout);
  const out: Veil[] = [];
  for (const region of PHOTO_REGIONS[plan.placement]) {
    for (const box of regions[region]) {
      for (const v of visible) {
        const cut = intersectBox(box, v);
        if (cut) out.push({ region, box: cut });
      }
    }
  }
  return out;
}

/** A region's photo brightness range (sRGB-encoded grey, 0–1) after blur evens it out. */
export type PhotoRange = { lo: number; hi: number };

export type BackingReadout = {
  blur: number;
  /** Auto opacity per region (regions without visible photo get 0). */
  opacity: Record<Region, number>;
  /** Busyness per region, 0 (flat) to 1 (very busy). */
  busy: Record<Region, number>;
  /** The photo's darkest and lightest parts per region, after blur. */
  range: Record<Region, PhotoRange>;
  /** Opacity of the frosted pills behind labels (when label backdrops are on). */
  pill: number;
  /** Whether label backdrops are drawn ('auto' turns them on for busy photos). */
  backdropsOn: boolean;
};

const MIN_OPACITY = 0.1;
const MAX_OPACITY = 0.95;
/** Busy regions get this much extra veil (at busyness 1) where there is text. */
const BUSY_EXTRA = 0.12;
/** Label pills are never thinner than this. */
const MIN_PILL = 0.35;

/** The backdrop text sees: the photo range under a veil of `veil` at `opacity`. */
export function veiledBackdrop(range: PhotoRange, veil: RGB, opacity: number): Backdrop {
  const at = (v: number): RGB => {
    const g = v * 255;
    const m = (c: number) => opacity * c + (1 - opacity) * g;
    return { r: m(veil.r), g: m(veil.g), b: m(veil.b) };
  };
  return { lo: at(range.lo), hi: at(range.hi) };
}

/** Text contrast in a region: `text` over the photo range under the veil. */
export const regionContrast = (range: PhotoRange, veil: RGB, opacity: number, text: RGB) =>
  backdropContrast(text, veiledBackdrop(range, veil, opacity));

/**
 * The lightest veil (0..0.95, steps of 0.01) that brings `text` to `target` over the range. A veil
 * on the same side as the text (a light veil under light text) cannot help and is never chosen by
 * Auto: it gets the maximum, and the editor flags it.
 */
export function veilOpacity(range: PhotoRange, veil: RGB, text: RGB, target: number): number {
  for (let i = 0; i <= MAX_OPACITY * 100; i++) {
    if (regionContrast(range, veil, i / 100, text) >= target) return i / 100;
  }
  return MAX_OPACITY;
}

/** The automatic veil color: on the far side from the text, in the palette's hue. */
export function autoVeilColor(hueHex: string, text: RGB, region: Region): RGB {
  const polarity = relativeLuminance(text) > 0.18 ? 'dark' : 'light';
  return paletteSurface(
    hueHex,
    polarity,
    region === 'topbar' || region === 'sidebar' ? 'frame' : 'panel',
  );
}

/**
 * Auto readability per region, text-aware:
 * - Blur: one for the whole visible photo, from how busy it is (edge density) and how uneven.
 * - Opacity: per region, the lightest veil of that region's color that brings `text` (the label
 *   color actually used) to 4.5:1 over that region's photo, plus a little more where it is busy.
 * - With label backdrops, frosted pills carry the labels, so the region veils stay light.
 */
export function autoBacking(
  lum: LumGrid,
  image: { width: number; height: number },
  focus: Focus,
  plan: PlacementPlan,
  layout: PageLayout,
  veil: Record<Region, RGB>,
  text: RGB,
  backdrops: LabelBackdrops = 'off',
): BackingReadout {
  const display = coverBox(image.width, image.height, layout.viewport, focus);
  const rects = (boxes: Box[]) => boxes.map((b) => regionInImage(display, b));
  const veils = backingBoxes(plan, layout);
  const visible = rects(photoVisibleBoxes(plan, layout));
  const busyAll = busyness(lum, visible);
  const blur = Math.max(autoBlur(statsOf(lum, visible)), blurForBusyness(busyAll));
  const backdropsOn = backdrops === 'on' || (backdrops === 'auto' && busyAll >= BUSY_FOR_BACKDROPS);
  const smoothing = (blur / READABILITY.maxBlur) * 0.75;
  const zero = () => Object.fromEntries(REGIONS.map((r) => [r, 0])) as Record<Region, number>;
  const opacity = zero();
  const busy = zero();
  const range = Object.fromEntries(REGIONS.map((r) => [r, { lo: 0.5, hi: 0.5 }])) as Record<
    Region,
    PhotoRange
  >;
  let pill = 0;
  for (const region of PHOTO_REGIONS[plan.placement]) {
    const boxes = veils.filter((v) => v.region === region).map((v) => v.box);
    if (boxes.length === 0) continue;
    const r = rects(boxes);
    const st = statsOf(lum, r);
    range[region] = {
      lo: st.p10 + (st.mean - st.p10) * smoothing,
      hi: st.p90 + (st.mean - st.p90) * smoothing,
    };
    busy[region] = busyness(lum, r);
    const need = veilOpacity(range[region], veil[region], text, ROLE_TARGET);
    const withBusy = need > 0 ? need + BUSY_EXTRA * busy[region] : 0;
    if (backdropsOn) {
      // Pills (with their own blur) carry the labels; the region keeps a light veil.
      const calmer = { lo: (range[region].lo + st.mean) / 2, hi: (range[region].hi + st.mean) / 2 };
      pill = Math.max(pill, veilOpacity(calmer, veil[region], text, ROLE_TARGET));
      opacity[region] = clampOpacity(withBusy * 0.35);
    } else {
      opacity[region] = clampOpacity(withBusy);
    }
  }
  // Pills are always visibly frosted when on, even where the photo alone would pass.
  pill = backdropsOn ? Math.max(MIN_PILL, pill) : 0;
  return { blur, opacity, busy, range, pill: Math.min(MAX_OPACITY, pill), backdropsOn };
}

/** Each region's veil color: the one chosen, or (Auto) a palette tone on the far side from the text. */
export function veilColors(bg: Background, hueHex: string, text: RGB): Record<Region, RGB> {
  return Object.fromEntries(
    REGIONS.map((r) => {
      const c = bg.backing[r].color;
      return [r, (c !== 'auto' && hexToRgb(c)) || autoVeilColor(hueHex, text, r)];
    }),
  ) as Record<Region, RGB>;
}

/**
 * Text contrast per region with the backing as drawn, and which regions have a backing the user
 * set by hand that leaves text under 4.5:1 ("Text hard to read").
 */
export function backingChecks(
  bg: Background,
  readout: Pick<BackingReadout, 'range'>,
  shownOpacity: Record<Region, number>,
  veil: Record<Region, RGB>,
  text: RGB,
): { contrast: Record<Region, number>; hard: Region[] } {
  const contrast = Object.fromEntries(REGIONS.map((r) => [r, 21])) as Record<Region, number>;
  const hard: Region[] = [];
  for (const r of PHOTO_REGIONS[bg.placement]) {
    contrast[r] = regionContrast(readout.range[r], veil[r], shownOpacity[r], text);
    const manual = !bg.backing[r].auto || bg.backing[r].color !== 'auto';
    if (manual && contrast[r] < ROLE_TARGET) hard.push(r);
  }
  return { contrast, hard };
}

/** Labels' contrast target: the region backing is planned for small text. */
const ROLE_TARGET = 4.5;
const clampOpacity = (a: number) =>
  Math.min(MAX_OPACITY, Math.max(MIN_OPACITY, Math.ceil(a * 100) / 100));

/**
 * The opacity and blur actually drawn: manual values, or the auto readout. With "Same for all
 * regions" on, auto regions share the highest auto opacity so one slider describes them all.
 */
export function shownBacking(
  bg: Background,
  auto: Pick<BackingReadout, 'blur' | 'opacity'> | null,
): { blur: number; opacity: Record<Region, number> } {
  const visible = PHOTO_REGIONS[bg.placement];
  const sharedAuto = auto ? Math.max(0, ...visible.map((r) => auto.opacity[r])) : 0;
  const opacity = Object.fromEntries(
    REGIONS.map((r) => {
      const b = bg.backing[r];
      if (!b.auto || !auto) return [r, b.opacity];
      return [r, bg.backingSame ? sharedAuto : auto.opacity[r]];
    }),
  ) as Record<Region, number>;
  return { blur: bg.blurAuto && auto ? auto.blur : bg.blur, opacity };
}

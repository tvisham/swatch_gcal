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
import { autoBlur, autoOpacity, statsOf, type LumGrid } from './readability';
import type { Scheme } from './surface';
import { REGIONS, type Background, type Placement, type Region } from './theme';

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

export type BackingReadout = {
  blur: number;
  /** Auto opacity per region (regions without visible photo get 0). */
  opacity: Record<Region, number>;
};

/**
 * Auto readability per region: one blur for the whole visible photo, then for each region the
 * smallest backing opacity that keeps its text at 4.5:1. `backingLum` is each region's backing
 * color luminance (the page's own color for 'auto').
 */
export function autoBacking(
  lum: LumGrid,
  image: { width: number; height: number },
  focus: Focus,
  plan: PlacementPlan,
  layout: PageLayout,
  backingLum: Record<Region, number>,
  scheme: Scheme,
): BackingReadout {
  const display = coverBox(image.width, image.height, layout.viewport, focus);
  const rects = (boxes: Box[]) => boxes.map((b) => regionInImage(display, b));
  const veils = backingBoxes(plan, layout);
  const blur = autoBlur(statsOf(lum, rects(photoVisibleBoxes(plan, layout))));
  const opacity = Object.fromEntries(REGIONS.map((r) => [r, 0])) as Record<Region, number>;
  for (const region of PHOTO_REGIONS[plan.placement]) {
    const boxes = veils.filter((v) => v.region === region).map((v) => v.box);
    if (boxes.length === 0) continue;
    opacity[region] = autoOpacity(statsOf(lum, rects(boxes)), backingLum[region], scheme, blur);
  }
  return { blur, opacity };
}

/**
 * The opacity and blur actually drawn: manual values, or the auto readout. With "Same for all
 * regions" on, auto regions share the highest auto opacity so one slider describes them all.
 */
export function shownBacking(
  bg: Background,
  auto: BackingReadout | null,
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

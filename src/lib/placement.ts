/**
 * What each placement means on the page: where the photo shows, which areas get a solid
 * page-colored "plate", whose surfaces are made see-through, and where auto readability measures.
 * Used by the content script (real page boxes) and the editor preview (stand-in boxes).
 */
import type { Box } from './cover';
import type { Placement } from './theme';

/** Boxes found on the page, in viewport pixels. */
export type PageLayout = {
  viewport: Box;
  /** The calendar area right of the sidebar and under the top bar. */
  main: Box | null;
  /** The visible empty-slot area: time grid in day/week view, day cells in month view. */
  timeGrid: Box | null;
};

export type PlacementPlan = {
  /** The placement actually drawn (differs from the chosen one when the page lacks a part). */
  placement: Placement;
  /** Whose plain surfaces become see-through: the calendar area only, or the whole page. */
  clear: 'main' | 'page';
  /** Where the photo shows. null = the whole viewport. */
  photo: Box | null;
  /** Solid page-colored block under the photo (Peek: the calendar area around the time grid). */
  plateUnder: Box | null;
  /** Solid page-colored block over the photo (Frame: the time grid). */
  plateOver: Box | null;
  /** Where the photo is visible, for auto readability: `include` minus `exclude`. */
  measure: { include: Box; exclude: Box | null };
};

export function intersectBox(a: Box, b: Box): Box | null {
  const x0 = Math.max(a.x, b.x);
  const y0 = Math.max(a.y, b.y);
  const x1 = Math.min(a.x + a.w, b.x + b.w);
  const y1 = Math.min(a.y + a.h, b.y + b.h);
  return x1 > x0 && y1 > y0 ? { x: x0, y: y0, w: x1 - x0, h: y1 - y0 } : null;
}

/** Smallest box around all non-empty boxes, or null if there are none. */
export function unionBoxes(boxes: Iterable<Box>): Box | null {
  let x0 = Infinity;
  let y0 = Infinity;
  let x1 = -Infinity;
  let y1 = -Infinity;
  for (const b of boxes) {
    if (b.w <= 0 || b.h <= 0) continue;
    x0 = Math.min(x0, b.x);
    y0 = Math.min(y0, b.y);
    x1 = Math.max(x1, b.x + b.w);
    y1 = Math.max(y1, b.y + b.h);
  }
  return x0 < x1 ? { x: x0, y: y0, w: x1 - x0, h: y1 - y0 } : null;
}

/**
 * The visible time grid: the day cells, cut down to the part of the scrolling area that is on
 * screen. Day cells alone can extend past the screen (the week grid is taller than the window);
 * the scrolling area alone includes the time labels, which scroll along with the grid.
 */
export function visibleTimeGrid(cells: Box | null, scroller: Box | null): Box | null {
  if (!cells) return null;
  return scroller ? intersectBox(cells, scroller) : cells;
}

/**
 * The plan for a placement. Returns null when a required page region is not ready.
 * Peek and Frame never fall back to a broader placement when the time grid is missing.
 */
export function planPlacement(placement: Placement, layout: PageLayout): PlacementPlan | null {
  const { viewport, main, timeGrid } = layout;
  const page: PlacementPlan = {
    placement: 'page',
    clear: 'page',
    photo: null,
    plateUnder: null,
    plateOver: null,
    measure: { include: viewport, exclude: null },
  };
  switch (placement) {
    case 'page':
      return page;
    case 'frame':
      if (!timeGrid) return null;
      return {
        ...page,
        placement: 'frame',
        plateOver: timeGrid,
        measure: { include: viewport, exclude: timeGrid },
      };
    case 'grid':
    case 'peek': {
      if (!main) return null;
      const grid: PlacementPlan = {
        placement: 'grid',
        clear: 'main',
        photo: main,
        plateUnder: null,
        plateOver: null,
        measure: { include: main, exclude: null },
      };
      if (placement === 'grid') return grid;
      if (!timeGrid) return null;
      return {
        ...grid,
        placement: 'peek',
        photo: timeGrid,
        plateUnder: main,
        measure: { include: timeGrid, exclude: null },
      };
    }
  }
}

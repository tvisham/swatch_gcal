import { describe, expect, it } from 'vitest';
import type { Box } from './cover';
import { intersectBox, planPlacement, unionBoxes, visibleTimeGrid } from './placement';

const viewport: Box = { x: 0, y: 0, w: 1440, h: 900 };
const main: Box = { x: 256, y: 64, w: 1168, h: 820 };
const timeGrid: Box = { x: 312, y: 200, w: 1112, h: 684 };
const layout = { viewport, main, timeGrid };

describe('box helpers', () => {
  it('intersects and rejects disjoint boxes', () => {
    expect(intersectBox({ x: 0, y: 0, w: 10, h: 10 }, { x: 5, y: 5, w: 10, h: 10 })).toEqual({
      x: 5,
      y: 5,
      w: 5,
      h: 5,
    });
    expect(intersectBox({ x: 0, y: 0, w: 1, h: 1 }, { x: 2, y: 2, w: 1, h: 1 })).toBeNull();
  });
  it('unions and skips empty boxes', () => {
    expect(
      unionBoxes([
        { x: 0, y: 0, w: 10, h: 10 },
        { x: 20, y: 5, w: 5, h: 20 },
        { x: -99, y: -99, w: 0, h: 0 },
      ]),
    ).toEqual({ x: 0, y: 0, w: 25, h: 25 });
    expect(unionBoxes([])).toBeNull();
  });
});

describe('visibleTimeGrid', () => {
  // Week view: 7 day columns 1152 px tall, scrolled so only part shows; the scrolling area
  // also holds the time-label column on its left.
  const cells: Box = { x: 312, y: -300, w: 1112, h: 1152 };
  const scroller: Box = { x: 256, y: 200, w: 1168, h: 684 };

  it('keeps only the on-screen day cells, without the time labels', () => {
    expect(visibleTimeGrid(cells, scroller)).toEqual({ x: 312, y: 200, w: 1112, h: 652 });
  });
  it('month view (no scrolling area) uses the day cells', () => {
    expect(visibleTimeGrid(cells, null)).toEqual(cells);
  });
  it('does not use the scrolling area alone because it also contains time labels', () => {
    expect(visibleTimeGrid(null, scroller)).toBeNull();
  });
});

describe('planPlacement', () => {
  it('Page: photo everywhere, whole page cleared, no plates', () => {
    expect(planPlacement('page', layout)).toEqual({
      placement: 'page',
      clear: 'page',
      photo: null,
      plateUnder: null,
      plateOver: null,
      measure: { include: viewport, exclude: null },
    });
  });

  it('Grid: photo in the calendar area only; top bar and sidebar untouched', () => {
    const p = planPlacement('grid', layout)!;
    expect(p.clear).toBe('main');
    expect(p.photo).toEqual(main);
    expect(p.plateUnder).toBeNull();
    expect(p.plateOver).toBeNull();
    expect(p.measure).toEqual({ include: main, exclude: null });
  });

  it('Peek: photo only in the time grid; the rest of the calendar area gets a solid plate', () => {
    const p = planPlacement('peek', layout)!;
    expect(p.placement).toBe('peek');
    expect(p.clear).toBe('main');
    expect(p.photo).toEqual(timeGrid);
    expect(p.plateUnder).toEqual(main);
    expect(p.plateOver).toBeNull();
    expect(p.measure).toEqual({ include: timeGrid, exclude: null });
  });

  it('Frame: photo everywhere except the time grid, which gets a solid plate on top', () => {
    const p = planPlacement('frame', layout)!;
    expect(p.placement).toBe('frame');
    expect(p.clear).toBe('page');
    expect(p.photo).toBeNull();
    expect(p.plateUnder).toBeNull();
    expect(p.plateOver).toEqual(timeGrid);
    expect(p.measure).toEqual({ include: viewport, exclude: timeGrid });
  });

  it('Peek and Frame are inverses: the photo shows in exactly one of them for any point', () => {
    const peek = planPlacement('peek', layout)!;
    const frame = planPlacement('frame', layout)!;
    const inside = (b: Box | null, x: number, y: number) =>
      b !== null && x >= b.x && x < b.x + b.w && y >= b.y && y < b.y + b.h;
    const showsPeek = (x: number, y: number) => inside(peek.photo, x, y);
    const showsFrame = (x: number, y: number) => !inside(frame.plateOver, x, y);
    for (let x = 5; x < viewport.w; x += 37) {
      for (let y = 5; y < viewport.h; y += 37) {
        expect(showsPeek(x, y)).not.toBe(showsFrame(x, y));
      }
    }
  });

  it('waits (null) for Grid and Peek until the calendar area exists', () => {
    expect(planPlacement('grid', { viewport, main: null, timeGrid: null })).toBeNull();
    expect(planPlacement('peek', { viewport, main: null, timeGrid: null })).toBeNull();
  });

  it('waits for a time grid instead of showing the wrong placement', () => {
    const noGrid = { viewport, main, timeGrid: null };
    expect(planPlacement('peek', noGrid)).toBeNull();
    expect(planPlacement('frame', noGrid)).toBeNull();
  });
});

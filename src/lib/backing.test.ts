import { describe, expect, it } from 'vitest';
import {
  autoBacking,
  backingBoxes,
  photoVisibleBoxes,
  PHOTO_REGIONS,
  regionBoxes,
  shownBacking,
  subtractBox,
} from './backing';
import type { Box } from './cover';
import { intersectBox, planPlacement, type PageLayout } from './placement';
import type { LumGrid } from './readability';
import {
  backingForAll,
  DEFAULT_BACKGROUND,
  PLACEMENTS,
  REGIONS,
  type Background,
  type Region,
} from './theme';

// 1000 × 600 page: top bar 60 px, sidebar 200 px, day headers 80 px, time labels 50 px.
const viewport: Box = { x: 0, y: 0, w: 1000, h: 600 };
const main: Box = { x: 200, y: 60, w: 790, h: 530 };
const timeGrid: Box = { x: 250, y: 140, w: 740, h: 450 };
const layout: PageLayout = { viewport, main, timeGrid };
const area = (boxes: Box[]) => boxes.reduce((s, b) => s + b.w * b.h, 0);
const inAny = (b: Box, boxes: Box[]) =>
  Math.abs(area(boxes.map((x) => intersectBox(b, x)).filter((x): x is Box => !!x)) - b.w * b.h) <
  1e-6;

describe('regions', () => {
  it('subtractBox leaves the frame around a hole', () => {
    const parts = subtractBox({ x: 0, y: 0, w: 10, h: 10 }, { x: 2, y: 3, w: 4, h: 4 });
    expect(area(parts)).toBe(100 - 16);
  });
  it('the four regions cover the page exactly once', () => {
    const r = regionBoxes(layout);
    const all = REGIONS.flatMap((k) => r[k]);
    expect(area(all)).toBe(viewport.w * viewport.h);
    for (let i = 0; i < all.length; i++)
      for (let j = i + 1; j < all.length; j++) expect(intersectBox(all[i], all[j])).toBeNull();
  });
  it('top bar is above the calendar area, headers wrap the time grid', () => {
    const r = regionBoxes(layout);
    expect(r.topbar).toEqual([{ x: 0, y: 0, w: 1000, h: 60 }]);
    expect(r.grid).toEqual([timeGrid]);
    expect(area(r.headers)).toBe(main.w * main.h - timeGrid.w * timeGrid.h);
  });
  it('schedule view (no time grid): the calendar area is the grid region', () => {
    const r = regionBoxes({ viewport, main, timeGrid: null });
    expect(r.grid).toEqual([main]);
    expect(r.headers).toEqual([]);
  });
});

describe('backing follows the placement', () => {
  const regionsShown = (placement: (typeof PLACEMENTS)[number]) => {
    const plan = planPlacement(placement, layout)!;
    return new Set(backingBoxes(plan, layout).map((v) => v.region));
  };
  it('each placement backs only the regions where its photo shows', () => {
    expect(regionsShown('page')).toEqual(new Set(['topbar', 'sidebar', 'headers', 'grid']));
    expect(regionsShown('grid')).toEqual(new Set(['headers', 'grid']));
    expect(regionsShown('peek')).toEqual(new Set(['grid']));
    expect(regionsShown('frame')).toEqual(new Set(['topbar', 'sidebar', 'headers']));
  });
  it('every backing box lies where the photo is visible (and so does the blur)', () => {
    for (const p of PLACEMENTS) {
      const plan = planPlacement(p, layout)!;
      const visible = photoVisibleBoxes(plan, layout);
      for (const v of backingBoxes(plan, layout)) expect(inAny(v.box, visible), p).toBe(true);
    }
  });
  it('Frame: the time grid is solid, so neither photo, blur nor backing reach it', () => {
    const plan = planPlacement('frame', layout)!;
    for (const b of photoVisibleBoxes(plan, layout)) expect(intersectBox(b, timeGrid)).toBeNull();
  });
});

describe('auto opacity per region', () => {
  // A 100 × 60 luminance map matching the page: dark everywhere, bright under the time grid.
  const W = 100;
  const H = 60;
  const data = new Float32Array(W * H);
  for (let y = 0; y < H; y++)
    for (let x = 0; x < W; x++) {
      const inGrid = x >= 25 && y >= 14;
      data[y * W + x] = inGrid ? 0.8 : 0.03;
    }
  const lum: LumGrid = { width: W, height: H, data };
  const white = Object.fromEntries(REGIONS.map((r) => [r, 1])) as Record<Region, number>;
  const run = (p: (typeof PLACEMENTS)[number]) =>
    autoBacking(
      lum,
      { width: 1000, height: 600 },
      [0.5, 0.5],
      planPlacement(p, layout)!,
      layout,
      white,
      'light',
    );

  it('light mode: a dark region needs more backing than a bright one', () => {
    const r = run('page');
    expect(r.opacity.topbar).toBeGreaterThan(0.4);
    expect(r.opacity.grid).toBeLessThan(0.2);
  });
  it('regions without visible photo get no backing', () => {
    const r = run('peek');
    expect(r.opacity.topbar).toBe(0);
    expect(r.opacity.sidebar).toBe(0);
    expect(r.opacity.grid).toBeGreaterThan(0);
  });
  it('blur is measured only where the photo is visible', () => {
    // Busy stripes only in the time grid.
    const busy = new Float32Array(W * H);
    for (let y = 0; y < H; y++)
      for (let x = 0; x < W; x++)
        busy[y * W + x] = x >= 25 && x < 99 && y >= 14 && y < 59 && x % 2 ? 0.9 : 0.05;
    const busyLum = { width: W, height: H, data: busy };
    const blurFor = (p: (typeof PLACEMENTS)[number]) =>
      autoBacking(
        busyLum,
        { width: 1000, height: 600 },
        [0.5, 0.5],
        planPlacement(p, layout)!,
        layout,
        white,
        'light',
      ).blur;
    expect(blurFor('peek')).toBeGreaterThan(0); // photo only in the busy grid
    expect(blurFor('frame')).toBe(0); // the busy grid is hidden under the plate
  });
  it('a dark backing in dark mode is chosen against light text', () => {
    const dark = Object.fromEntries(REGIONS.map((r) => [r, 0.01])) as Record<Region, number>;
    const r = autoBacking(
      lum,
      { width: 1000, height: 600 },
      [0.5, 0.5],
      planPlacement('page', layout)!,
      layout,
      dark,
      'dark',
    );
    expect(r.opacity.grid).toBeGreaterThan(r.opacity.topbar);
  });
});

describe('shown backing', () => {
  const readout = { blur: 5, opacity: { topbar: 0.6, sidebar: 0.2, headers: 0.3, grid: 0.1 } };
  const bg = (patch: Partial<Background>): Background => ({
    ...DEFAULT_BACKGROUND,
    placement: 'page',
    ...patch,
  });
  it('same for all regions: one value, the highest the regions need', () => {
    const s = shownBacking(bg({ backingSame: true }), readout);
    for (const r of REGIONS) expect(s.opacity[r]).toBe(0.6);
  });
  it('per region: each its own', () => {
    expect(shownBacking(bg({ backingSame: false }), readout).opacity).toEqual(readout.opacity);
  });
  it('a manual region keeps its value; others stay automatic', () => {
    const backing = backingForAll({ color: 'auto', opacity: 0.35, auto: true });
    backing.grid = { color: '#ffffff', opacity: 0.7, auto: false };
    const s = shownBacking(bg({ backingSame: false, backing }), readout);
    expect(s.opacity).toEqual({ topbar: 0.6, sidebar: 0.2, headers: 0.3, grid: 0.7 });
  });
  it('blur: auto or manual', () => {
    expect(shownBacking(bg({ blurAuto: true }), readout).blur).toBe(5);
    expect(shownBacking(bg({ blurAuto: false, blur: 9 }), readout).blur).toBe(9);
  });
  it('the photo regions per placement are listed for the editor', () => {
    expect(PHOTO_REGIONS.peek).toEqual(['grid']);
  });
});

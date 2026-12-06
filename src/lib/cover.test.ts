import { describe, expect, it } from 'vitest';
import { coverBox, regionInImage } from './cover';

const frame = { x: 0, y: 0, w: 1600, h: 900 };

describe('coverBox', () => {
  it('fills the frame and keeps aspect ratio', () => {
    const b = coverBox(1000, 1000, frame, [0.5, 0.5]);
    expect(b.w).toBe(1600);
    expect(b.h).toBe(1600);
    expect(b.y).toBe(-350);
  });
  it('focus 0 aligns the top edge, focus 1 the bottom edge', () => {
    expect(coverBox(1000, 1000, frame, [0.5, 0]).y).toBe(0);
    const bottom = coverBox(1000, 1000, frame, [0.5, 1]);
    expect(bottom.y + bottom.h).toBe(900);
  });
});

describe('regionInImage', () => {
  it('the whole frame maps to the visible slice', () => {
    const d = coverBox(1000, 1000, frame, [0.5, 0.5]);
    const r = regionInImage(d, frame);
    expect(r.x).toBe(0);
    expect(r.w).toBe(1);
    expect(r.y).toBeCloseTo(350 / 1600, 10);
    expect(r.h).toBeCloseTo(900 / 1600, 10);
  });
  it('clamps regions outside the image', () => {
    const d = { x: 0, y: 0, w: 100, h: 100 };
    expect(regionInImage(d, { x: 200, y: 0, w: 50, h: 50 }).w).toBe(0);
  });
});

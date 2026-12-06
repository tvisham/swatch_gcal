import { describe, expect, it } from 'vitest';
import { PLACEMENTS } from '../lib/theme';
import { BOXES, previewPlan } from './previewLayout';

describe('preview placements', () => {
  it.each(PLACEMENTS)('%s is drawn as itself, not a fallback', (placement) => {
    expect(previewPlan(placement).placement).toBe(placement);
  });

  it('the stand-in time grid leaves out the day headers and time labels', () => {
    expect(BOXES.grid.y).toBeGreaterThan(BOXES.main.y);
    expect(BOXES.grid.x).toBeGreaterThan(BOXES.main.x);
  });
});

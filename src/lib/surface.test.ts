import { describe, expect, it } from 'vitest';
import { hexToRgb } from './color';
import { isSurfaceColor, schemeOf } from './surface';

const c = (hex: string, a = 1) => ({ ...hexToRgb(hex)!, a });

describe('isSurfaceColor', () => {
  it.each(['#ffffff', '#f8fafd', '#f1f3f4', '#131314', '#1f1f1f'])('%s is a surface', (hex) => {
    expect(isSurfaceColor(c(hex))).toBe(true);
  });
  it.each([
    ['#dadce0', 'grid line grey'],
    ['#616161', 'Graphite event'],
    ['#039be5', 'Peacock event'],
    ['#e8f0fe', 'light blue selection'],
    ['#3c4043', 'dark divider'],
  ])('%s (%s) is not a surface', (hex) => {
    expect(isSurfaceColor(c(hex))).toBe(false);
  });
  it('translucent overlays are not surfaces', () => {
    expect(isSurfaceColor(c('#ffffff', 0.5))).toBe(false);
  });
});

describe('schemeOf', () => {
  it('tells light from dark', () => {
    expect(schemeOf(hexToRgb('#ffffff')!)).toBe('light');
    expect(schemeOf(hexToRgb('#1f1f1f')!)).toBe('dark');
  });
});

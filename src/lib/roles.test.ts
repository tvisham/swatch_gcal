import { describe, expect, it } from 'vitest';
import { hexToRgb, rgbToHex, rgbToLch, type RGB } from './color';
import { GOOGLE_EVENT_COLORS, deriveRoles, effectiveRoles, isAccentLike, rehue } from './roles';
import { DEFAULT_THEME } from './theme';

const rgb = (hex: string) => hexToRgb(hex)!;
const lch = (c: RGB) => rgbToLch(c);

describe('isAccentLike', () => {
  it.each(['#1a73e8', '#0b57d0', '#d3e3fd', '#e8f0fe', '#a8c7fa', '#c2e7ff'])(
    'Google UI blue %s is an accent',
    (hex) => expect(isAccentLike(rgb(hex))).toBe(true),
  );
  it.each(['#ffffff', '#f8fafd', '#1f1f1f', '#d50000', '#33b679', '#f6bf26'])(
    '%s is not an accent',
    (hex) => expect(isAccentLike(rgb(hex))).toBe(false),
  );
  it('the event color list is lowercase hex', () => {
    for (const c of GOOGLE_EVENT_COLORS) expect(c).toMatch(/^#[0-9a-f]{6}$/);
  });
});

describe('deriveRoles', () => {
  const palette = ['#e9e4d8', '#2f5d50', '#c8553d', '#f6f1e7', '#7a8b99'];
  it('tint = dominant, surface = lightest, accent = most colorful mid-tone', () => {
    expect(deriveRoles(palette)).toEqual({
      tint: '#e9e4d8',
      surface: '#f6f1e7',
      accent: '#c8553d',
    });
  });
  it('an empty palette keeps Google-like defaults', () => {
    expect(deriveRoles([])).toEqual(DEFAULT_THEME.roles);
  });
  it('effectiveRoles derives only when roles were never set', () => {
    expect(effectiveRoles({ palette, roles: DEFAULT_THEME.roles }).accent).toBe('#c8553d');
    const custom = { tint: '#111111', surface: '#222222', accent: '#333333' };
    expect(effectiveRoles({ palette, roles: custom })).toEqual(custom);
  });
});

describe('rehue', () => {
  it("accent keeps each blue's lightness and takes the accent hue", () => {
    const accent = '#c8553d';
    for (const blue of ['#0b57d0', '#1a73e8', '#d3e3fd', '#a8c7fa']) {
      const out = lch(rehue(rgb(blue), accent, 'accent'));
      expect(out.L).toBeCloseTo(lch(rgb(blue)).L, 0);
      expect(Math.abs(out.h - lch(rgb(accent)).h)).toBeLessThan(2);
    }
  });
  it('light selection blues stay subtle, strong blues stay strong', () => {
    const light = lch(rehue(rgb('#e8f0fe'), '#c8553d', 'accent'));
    const strong = lch(rehue(rgb('#0b57d0'), '#c8553d', 'accent'));
    expect(light.C).toBeLessThan(15);
    expect(strong.C).toBeGreaterThan(30);
  });
  it('tint and surface stay calm, and pure white takes a faint tint', () => {
    const t = lch(rehue(rgb('#f8fafd'), '#2f5d50', 'tint'));
    const s = lch(rehue(rgb('#ffffff'), '#2f5d50', 'surface'));
    expect(t.C).toBeLessThanOrEqual(12.01);
    expect(s.C).toBeLessThanOrEqual(6.01);
    expect(rgbToHex(rehue(rgb('#ffffff'), '#2f5d50', 'surface'))).not.toBe('#ffffff');
  });
  it('works in dark mode: dark surfaces stay dark', () => {
    expect(lch(rehue(rgb('#1e1f20'), '#2f5d50', 'surface')).L).toBeCloseTo(
      lch(rgb('#1e1f20')).L,
      0,
    );
  });
});

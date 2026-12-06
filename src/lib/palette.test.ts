import { describe, expect, it } from 'vitest';
import { harmonize, ruleBreaks } from './harmony';
import { fromPicture, rebuildPalette, remapRoles, seedsOf, withPalette } from './palette';
import { DEFAULT_THEME, type Theme } from './theme';

const extracted = [
  { hex: '#2f5d50', share: 0.5 },
  { hex: '#e9e4d8', share: 0.3 },
  { hex: '#c8553d', share: 0.2 },
];
const base = (patch: Partial<Theme> = {}): Theme => ({
  ...structuredClone(DEFAULT_THEME),
  extracted,
  ...patch,
});

describe('seedsOf', () => {
  it('uses the picture colors, or an older theme’s palette', () => {
    expect(seedsOf(base())).toBe(extracted);
    expect(seedsOf({ extracted: [], palette: ['#111111', '#eeeeee'] })).toEqual([
      { hex: '#111111', share: 0.5 },
      { hex: '#eeeeee', share: 0.5 },
    ]);
  });
});

describe('rebuildPalette', () => {
  it('is the engine’s palette for the theme’s settings, and it keeps the rules', () => {
    const t = rebuildPalette(base({ harmony: 'triadic', mood: 'pastel', variant: 2 }));
    expect(t.palette).toEqual(
      harmonize({ seeds: extracted, mode: 'triadic', mood: 'pastel', variant: 2 }),
    );
    expect(ruleBreaks(t.palette)).toEqual([]);
  });
  it('keeps locked colors and moves calendars with their slot', () => {
    const first = rebuildPalette(base());
    const t = rebuildPalette({
      ...first,
      locked: [1],
      calendarColors: { '#039be5': first.palette[1], '#d50000': first.palette[2] },
      harmony: 'complementary',
      variant: 5,
    });
    expect(t.palette[1]).toBe(first.palette[1]);
    expect(t.calendarColors).toEqual({ '#039be5': t.palette[1], '#d50000': t.palette[2] });
  });
  it('leaves a theme without colors alone', () => {
    const t = base({ extracted: [] });
    expect(rebuildPalette(t)).toBe(t);
  });
});

describe('roles', () => {
  it('automatic roles stay automatic', () => {
    expect(remapRoles(DEFAULT_THEME.roles, ['#111111'], ['#222222'])).toEqual(DEFAULT_THEME.roles);
  });
  it('chosen roles follow their slot', () => {
    const roles = { tint: '#aaaaaa', surface: '#bbbbbb', accent: '#cccccc' };
    const out = remapRoles(
      roles,
      ['#aaaaaa', '#bbbbbb', '#cccccc'],
      ['#a1a1a1', '#b1b1b1', '#c1c1c1'],
    );
    expect(out).toEqual({ tint: '#a1a1a1', surface: '#b1b1b1', accent: '#c1c1c1' });
  });
});

describe('withPalette and fromPicture', () => {
  it('drops locks past the end of a shorter palette', () => {
    const t = withPalette(base({ palette: ['#111111', '#222222', '#333333'], locked: [0, 2] }), [
      '#444444',
      '#555555',
    ]);
    expect(t.locked).toEqual([0]);
  });
  it('a new picture resets locks, reshuffles and roles', () => {
    const t = fromPicture(
      base({
        locked: [0],
        variant: 9,
        roles: { tint: '#111111', surface: '#222222', accent: '#333333' },
      }),
      extracted,
    );
    expect(t).toMatchObject({ locked: [], variant: 0, roles: DEFAULT_THEME.roles, extracted });
    expect(t.palette.length).toBeGreaterThanOrEqual(5);
  });
});

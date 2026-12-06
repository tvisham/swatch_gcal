import { describe, expect, it } from 'vitest';
import { contrastRatio, hexToRgb, parseCssColor, rgbToLch, type RGB } from './color';
import {
  accentVars,
  chipSize,
  eventVars,
  eventVarsCss,
  GLASS_ALPHA,
  MIN_TEXT_CONTRAST,
} from './eventStyles';
import { GOOGLE_EVENT_COLORS } from './roles';

const LIGHT_PAPER: RGB = { r: 255, g: 255, b: 255 };
const DARK_PAPER = hexToRgb('#1f1f1f')!;
const rgb = (hex: string) => hexToRgb(hex)!;
const COLORS = [
  ...GOOGLE_EVENT_COLORS,
  '#2f5d50',
  '#f6f1e7',
  '#e9c46a',
  '#ffff00',
  '#000000',
  '#ffffff',
  '#cdbbd6',
];

describe('eventVars: every text color is readable', () => {
  for (const [name, paper] of [
    ['light', LIGHT_PAPER],
    ['dark', DARK_PAPER],
  ] as const) {
    it(`${name} mode`, () => {
      for (const hex of COLORS) {
        const v = eventVars(hex, paper);
        const at = `${hex} (${name})`;
        expect(contrastRatio(rgb(v.ink), rgb(v.c)), at).toBeGreaterThanOrEqual(4);
        expect(contrastRatio(rgb(v.toneInk), rgb(v.tone)), at).toBeGreaterThanOrEqual(
          MIN_TEXT_CONTRAST,
        );
        expect(contrastRatio(rgb(v.line), paper), at).toBeGreaterThanOrEqual(MIN_TEXT_CONTRAST);
      }
    });
  }
});

describe('eventVars: looks', () => {
  it('the soft fill is light on a light page and dark on a dark page', () => {
    expect(rgbToLch(rgb(eventVars('#039be5', LIGHT_PAPER).tone)).L).toBeGreaterThan(85);
    expect(rgbToLch(rgb(eventVars('#039be5', DARK_PAPER).tone)).L).toBeLessThan(35);
  });
  it('the soft fill and its text keep the calendar’s hue', () => {
    const h = rgbToLch(rgb('#d50000')).h;
    const v = eventVars('#d50000', LIGHT_PAPER);
    for (const hex of [v.tone, v.toneInk])
      expect(Math.abs(rgbToLch(rgb(hex)).h - h)).toBeLessThan(12);
  });
  it('the frosted fill is the calendar color, see-through', () => {
    const g = parseCssColor(eventVars('#2f5d50', LIGHT_PAPER).glass)!;
    expect(g).toMatchObject({ r: 47, g: 93, b: 80 });
    expect(g.a).toBeCloseTo(GLASS_ALPHA);
  });
  it('writes every variable', () => {
    const css = eventVarsCss(eventVars('#2f5d50', LIGHT_PAPER));
    for (const name of ['c', 'ink', 'tone', 'tone-ink', 'line', 'glass', 'glass-ink'])
      expect(css).toContain(`--swatch-${name}: `);
  });
  it('accent variables for the today marker', () => {
    expect(Object.keys(accentVars('#c8553d', LIGHT_PAPER))).toEqual([
      '--swatch-accent',
      '--swatch-accent-ink',
      '--swatch-accent-line',
      '--swatch-accent-tone',
      '--swatch-accent-tone-ink',
    ]);
  });
});

describe('chipSize', () => {
  it('tiny one-liners, short events, and tall ones', () => {
    expect(chipSize(18)).toBe('tiny'); // month view chip
    expect(chipSize(24)).toBe('short'); // 30-minute event
    expect(chipSize(48)).toBe('tall');
  });
});

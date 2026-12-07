import { describe, expect, it } from 'vitest';
import { hexToRgb } from './color';
import { backdropFromHex, fixAll } from './fixAll';
import {
  MAX_ITEMS,
  roleFromTokens,
  snippet,
  stackBackdrop,
  summarize,
  textContrast,
  textTarget,
  type CheckItem,
  type CheckResult,
} from './readabilityScan';
import { solidBackdrop } from './textColors';
import { DEFAULT_BACKGROUND, DEFAULT_THEME, type Theme } from './theme';

const rgb = (h: string) => hexToRgb(h)!;
const item = (patch: Partial<CheckItem>): CheckItem => ({
  text: 'Week 12',
  role: 'labels',
  where: 'Top bar',
  contrast: 2,
  target: 4.5,
  color: '#f7e6ea',
  bg: '#fbf0f3',
  photo: true,
  ...patch,
});
const result = (failing: CheckItem[]): CheckResult => ({
  id: 1,
  at: 1,
  scheme: 'dark',
  scanned: 100,
  failing,
  failingCount: failing.length,
});

describe('what text sits on', () => {
  it('see-through backgrounds blend over what is below', () => {
    const b = stackBackdrop(solidBackdrop(rgb('#000000')), [{ r: 255, g: 255, b: 255, a: 0.5 }]);
    expect(b.lo.r).toBeCloseTo(127.5);
  });
  it('the nearest layer is on top', () => {
    const b = stackBackdrop(solidBackdrop(rgb('#000000')), [
      { r: 255, g: 0, b: 0, a: 1 },
      { r: 0, g: 0, b: 255, a: 1 },
    ]);
    expect(b.lo).toEqual({ r: 255, g: 0, b: 0 });
  });
  it('a photo range keeps both ends', () => {
    const b = stackBackdrop({ lo: rgb('#000000'), hi: rgb('#ffffff') }, [
      { r: 0, g: 0, b: 0, a: 0.5 },
    ]);
    expect(b.lo.r).toBe(0);
    expect(b.hi.r).toBeCloseTo(127.5);
  });
  it('see-through text loses contrast', () => {
    const b = solidBackdrop(rgb('#ffffff'));
    expect(textContrast({ r: 0, g: 0, b: 0, a: 0.5 }, b)).toBeLessThan(
      textContrast({ r: 0, g: 0, b: 0, a: 1 }, b),
    );
  });
});

describe('targets and roles', () => {
  it('role targets; large untouched text needs 3:1, small 4.5:1', () => {
    expect(textTarget('headings', 12)).toBe(3);
    expect(textTarget('labels', 30)).toBe(4.5);
    expect(textTarget(null, 22)).toBe(3);
    expect(textTarget(null, 13)).toBe(4.5);
  });
  it('roles come from the recolor marks', () => {
    expect(roleFromTokens('sbg-ffffff xlb-3c4043', false)).toBe('labels');
    expect(roleFromTokens('xhd-1f1f1f', false)).toBe('headings');
    expect(roleFromTokens('xsc-5f6368', false)).toBe('secondary');
    expect(roleFromTokens('sbg-ffffff', false)).toBeNull();
    expect(roleFromTokens(null, true)).toBe('eventTitles');
  });
  it('the list is worst first, without repeats, and capped', () => {
    const many = Array.from({ length: MAX_ITEMS + 10 }, (_, i) =>
      item({ text: `t${i}`, contrast: 1 + i / 100 }),
    );
    const s = summarize([...many, many[0]]);
    expect(s.failingCount).toBe(MAX_ITEMS + 10);
    expect(s.failing).toHaveLength(MAX_ITEMS);
    expect(s.failing[0].text).toBe('t0');
    expect(snippet('  a   long\n text  ')).toBe('a long text');
    expect(snippet('x'.repeat(50))).toHaveLength(40);
  });
});

describe('Fix all', () => {
  const PINK = '#e8a0b4';
  const base: Theme = {
    ...structuredClone(DEFAULT_THEME),
    palette: [PINK, '#9c4a62', '#5a2b38'],
    roles: { tint: PINK, surface: '#fbf3f5', accent: '#9c4a62' },
    background: { ...structuredClone(DEFAULT_BACKGROUND), imageKey: 'bg:x', placement: 'frame' },
    labelBackdrops: 'off',
  };
  const dark = solidBackdrop(rgb('#2a1a1f'));

  it('a manual label color that fails gets the nearest readable shade', () => {
    const t: Theme = {
      ...base,
      text: { ...base.text, labels: { mode: 'manual', color: '#7a4a58' } },
    };
    const out = fixAll(t, result([item({ role: 'labels', photo: false })]), dark, []);
    const fixed = out.theme.text.labels;
    expect(fixed.mode).toBe('manual');
    expect(fixed.color).not.toBe('#7a4a58');
    expect(out.changes[0]).toMatch(/^Labels: #7a4a58 → #/);
  });
  it('a kept color is fixed too, and the keep flag cleared', () => {
    const t: Theme = {
      ...base,
      text: { ...base.text, icons: { mode: 'manual', color: '#4a3036', keepAnyway: true } },
    };
    const out = fixAll(t, result([]), dark, []);
    expect(out.theme.text.icons.keepAnyway).toBeUndefined();
    expect(out.theme.text.icons.color).not.toBe('#4a3036');
  });
  it('manual veils that fail go back to Auto', () => {
    const bg = structuredClone(base.background!);
    bg.backing.topbar = { color: '#fff5f8', opacity: 0.6, auto: false };
    const out = fixAll({ ...base, background: bg }, result([]), dark, ['topbar']);
    expect(out.theme.background!.backing.topbar).toEqual({
      color: 'auto',
      opacity: 0.6,
      auto: true,
    });
    expect(out.changes.join()).toMatch(/Top bar/);
  });
  it('picture calendars get an automatic overlay and title color', () => {
    const t: Theme = {
      ...base,
      calendarImages: {
        '#039be5': {
          imageKey: 'img:a',
          focus: [0.5, 0.5],
          overlay: 0.1,
          overlayAuto: false,
          text: 'light',
        },
      },
    };
    const out = fixAll(
      t,
      result([item({ role: 'eventTitles', image: true, calendar: '#039be5', photo: false })]),
      dark,
      [],
    );
    expect(out.theme.calendarImages['#039be5']).toMatchObject({ overlayAuto: true, text: 'auto' });
  });
  it('automatic text still failing over the photo switches label backdrops on', () => {
    const out = fixAll(base, result([item({ role: 'labels', photo: true })]), dark, []);
    expect(out.theme.labelBackdrops).toBe('on');
  });
  it("text Swatch doesn't theme is only reported", () => {
    const out = fixAll(base, result([item({ role: null, photo: false })]), dark, []);
    expect(out.unthemed).toBe(1);
    expect(out.changes).toEqual([]);
    expect(out.theme).toEqual(base);
  });
  it('backdrops come back from hex', () => {
    expect(backdropFromHex({ lo: '#000000', hi: '#ffffff' })).toEqual({
      lo: rgb('#000000'),
      hi: rgb('#ffffff'),
    });
    expect(backdropFromHex(null)).toBeNull();
  });
});

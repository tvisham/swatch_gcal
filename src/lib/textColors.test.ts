import { describe, expect, it } from 'vitest';
import { contrastRatio, hexToRgb, lchToRgb, rgbToLch, toGamut, type RGB } from './color';
import { rehue } from './roles';
import {
  accentShade,
  autoShade,
  backdropContrast,
  darkEventFill,
  eventTitleShade,
  makeReadable,
  mergeBackdrops,
  paletteSurface,
  resolveRole,
  resolveTextColors,
  ROLE_INFO,
  solidBackdrop,
  type Backdrop,
} from './textColors';
import {
  autoText,
  DEFAULT_THEME,
  normalizeTheme,
  TEXT_ROLES,
  TEXT_STYLES,
  type Theme,
} from './theme';

const rgb = (hex: string) => hexToRgb(hex)!;
const lch = (hex: string) => rgbToLch(rgb(hex));
const hueGap = (a: number, b: number) => Math.abs(((a - b + 540) % 360) - 180);

const PINK = '#e8a0b4';
const pinkTheme: Theme = {
  ...structuredClone(DEFAULT_THEME),
  palette: [PINK, '#f6dfe6', '#9c4a62', '#5a2b38', '#d9c2a7'],
  roles: { tint: PINK, surface: '#fbf3f5', accent: '#9c4a62' },
};

/** Light page, dark page, and a busy pink lace photo under a light and a dark veil. */
const BACKDROPS: Record<string, Backdrop> = {
  light: solidBackdrop(rgb('#fbf5f7')),
  dark: solidBackdrop(rgb('#2a1a1f')),
  'busy, light veil': { lo: rgb('#c9a3ae'), hi: rgb('#fff4f7') },
  'busy, dark veil': { lo: rgb('#1a0f13'), hi: rgb('#6a4a54') },
};

describe('automatic role colors', () => {
  it('keep the palette hue within a few degrees and meet every target', () => {
    for (const [name, b] of Object.entries(BACKDROPS))
      for (const role of TEXT_ROLES) {
        const target = ROLE_INFO[role].target;
        const s = autoShade(PINK, b, target, 'tinted');
        expect(s.contrast, `${name} ${role}`).toBeGreaterThanOrEqual(target);
        expect(backdropContrast(rgb(s.color), b)).toBeGreaterThanOrEqual(target);
        if (lch(s.color).C > 2) expect(hueGap(lch(s.color).h, lch(PINK).h), name).toBeLessThan(6);
      }
  });
  it('light tinted text on dark, dark tinted text on light; never plain black or white', () => {
    const onDark = autoShade(PINK, BACKDROPS.dark, 4.5, 'tinted').color;
    const onLight = autoShade(PINK, BACKDROPS.light, 4.5, 'tinted').color;
    expect(lch(onDark).L).toBeGreaterThan(80);
    expect(lch(onLight).L).toBeLessThan(35);
    for (const c of [onDark, onLight]) {
      expect(['#ffffff', '#000000']).not.toContain(c);
      expect(lch(c).C).toBeGreaterThan(3);
    }
  });
  it('every text style passes on light, dark and busy backgrounds', () => {
    for (const style of TEXT_STYLES)
      for (const [name, b] of Object.entries(BACKDROPS)) {
        const all = resolveTextColors({ ...pinkTheme, textStyle: style }, b);
        for (const role of TEXT_ROLES)
          expect(all[role].pass, `${style} / ${name} / ${role}: ${all[role].contrast}`).toBe(true);
      }
  });
  it('Soft is gentlest, High contrast strongest, Classic is black or white', () => {
    const b = BACKDROPS.light;
    const soft = autoShade(PINK, b, 4.5, 'soft').contrast;
    const tinted = autoShade(PINK, b, 4.5, 'tinted').contrast;
    const high = autoShade(PINK, b, 4.5, 'high').contrast;
    expect(soft).toBeLessThan(tinted);
    expect(tinted).toBeLessThan(high);
    expect(high).toBeGreaterThanOrEqual(7);
    expect(autoShade(PINK, b, 4.5, 'classic').color).toBe('#000000');
    expect(autoShade(PINK, BACKDROPS.dark, 4.5, 'classic').color).toBe('#ffffff');
  });
  it('accents keep the accent hue and stand out 3:1', () => {
    for (const b of Object.values(BACKDROPS)) {
      const a = accentShade('#9c4a62', b, 'tinted');
      expect(a.contrast).toBeGreaterThanOrEqual(3);
      expect(hueGap(lch(a.color).h, lch('#9c4a62').h)).toBeLessThan(6);
    }
  });
});

describe('Make readable', () => {
  it('finds the nearest passing lightness, keeping the hue', () => {
    const b = BACKDROPS.light;
    const start = '#e0a0b0'; // too light on a light page
    const fixed = makeReadable(start, b, 4.5)!;
    expect(fixed.contrast).toBeGreaterThanOrEqual(4.5);
    expect(hueGap(lch(fixed.color).h, lch(start).h)).toBeLessThan(6);
    // Half a step (in LCh lightness) closer to the start no longer passes.
    const from = lch(start);
    const L = lch(fixed.color).L;
    const closer = lchToRgb(toGamut({ L: L + 0.75 * Math.sign(from.L - L), C: from.C, h: from.h }));
    expect(backdropContrast(closer, b)).toBeLessThan(4.5);
  });
  it('moves the shortest way: up on dark backdrops, down on light ones', () => {
    expect(lch(makeReadable('#7a4a58', BACKDROPS.dark, 4.5)!.color).L).toBeGreaterThan(
      lch('#7a4a58').L,
    );
    expect(lch(makeReadable('#c08a98', BACKDROPS.light, 4.5)!.color).L).toBeLessThan(
      lch('#c08a98').L,
    );
  });
  it('leaves a passing color alone', () => {
    expect(makeReadable('#3b1f27', BACKDROPS.light, 4.5)!.color).toBe('#3b1f27');
  });
  it('gives up when no lightness passes against both ends of a wide backdrop', () => {
    // Mid grey reaches about 4.6:1 against both black and white; 5:1 is out of reach.
    expect(makeReadable(PINK, { lo: rgb('#000000'), hi: rgb('#ffffff') }, 5)).toBeNull();
  });
});

describe('manual role colors', () => {
  it('a failing color is not applied unless kept anyway', () => {
    const b = BACKDROPS.light;
    const blocked = resolveRole({ mode: 'manual', color: '#f0d0d8' }, PINK, b, 4.5, 'tinted');
    expect(blocked.blocked).toBe(true);
    expect(blocked.color).toBe(blocked.auto.color);
    const kept = resolveRole(
      { mode: 'manual', color: '#f0d0d8', keepAnyway: true },
      PINK,
      b,
      4.5,
      'tinted',
    );
    expect(kept.kept).toBe(true);
    expect(kept.color).toBe('#f0d0d8');
    expect(kept.pass).toBe(false);
  });
  it('a passing color is applied', () => {
    const r = resolveRole(
      { mode: 'manual', color: '#3b1f27' },
      PINK,
      BACKDROPS.light,
      4.5,
      'tinted',
    );
    expect(r.manual && r.pass && r.color === '#3b1f27').toBe(true);
  });
});

describe('dark mode surfaces', () => {
  it('event fills turn deep and muted, keeping the hue', () => {
    for (const hex of [PINK, '#a7c4a0', '#f4a261', '#264653']) {
      const d = darkEventFill(hex);
      expect(lch(d).L).toBeGreaterThanOrEqual(23.5);
      expect(lch(d).L).toBeLessThanOrEqual(32.5);
      expect(lch(d).C).toBeLessThanOrEqual(lch(hex).C);
      if (lch(hex).C > 10) expect(hueGap(lch(d).h, lch(hex).h)).toBeLessThan(8);
      // And light tinted titles read on them.
      const title = eventTitleShade(d, { mode: 'auto' }, 'tinted');
      expect(title.contrast).toBeGreaterThanOrEqual(4.5);
      expect(lch(title.color).L).toBeGreaterThan(75);
    }
  });
  it('palette surfaces: a deep tone in dark mode, a light tint in light mode, never plain', () => {
    const dark = paletteSurface(PINK, 'dark');
    const light = paletteSurface(PINK, 'light');
    expect(rgbToLch(dark).L).toBeLessThan(20);
    expect(rgbToLch(light).L).toBeGreaterThan(90);
    for (const c of [dark, light]) {
      expect(rgbToLch(c).C).toBeGreaterThan(2);
      expect(hueGap(rgbToLch(c).h, lch(PINK).h)).toBeLessThan(8);
    }
  });
  it("Google's dark panels take the palette hue with visible color (not plain grey)", () => {
    const panel: RGB = { r: 32, g: 33, b: 36 };
    const tinted = rehue(panel, PINK, 'tint');
    expect(rgbToLch(tinted).C).toBeGreaterThan(8);
    expect(Math.abs(rgbToLch(tinted).L - rgbToLch(panel).L)).toBeLessThan(1);
    // Text still reads on it.
    const text = autoShade(PINK, solidBackdrop(tinted), 4.5, 'tinted');
    expect(contrastRatio(rgb(text.color), tinted)).toBeGreaterThanOrEqual(4.5);
  });
});

describe('backdrops', () => {
  it('merging keeps the darkest and lightest ends', () => {
    const m = mergeBackdrops([BACKDROPS.light, BACKDROPS['busy, light veil']]);
    expect(m.hi).toEqual(rgb('#fff4f7'));
    expect(m.lo).toEqual(rgb('#c9a3ae'));
  });
});

describe('migration', () => {
  it('old themes get Tinted to match, Auto backdrops, Title bar, every role automatic', () => {
    const t = normalizeTheme({ name: 'old', palette: [PINK] });
    expect(t.text).toEqual(autoText());
    expect(t.textStyle).toBe('tinted');
    expect(t.labelBackdrops).toBe('auto');
    expect(t.eventImageLayout).toBe('titlebar');
  });
  it('keeps valid role settings and drops broken ones', () => {
    const t = normalizeTheme({
      text: {
        headings: { mode: 'manual', color: '#3B1F27' },
        labels: { mode: 'manual', color: 'red' },
        icons: { mode: 'manual', color: '#112233', keepAnyway: true },
        lines: 'nonsense',
      },
      textStyle: 'neon',
    });
    expect(t.text.headings).toEqual({ mode: 'manual', color: '#3b1f27' });
    expect(t.text.labels).toEqual({ mode: 'auto' });
    expect(t.text.icons).toEqual({ mode: 'manual', color: '#112233', keepAnyway: true });
    expect(t.text.lines).toEqual({ mode: 'auto' });
    expect(t.textStyle).toBe('tinted');
  });
});

import { describe, expect, it } from 'vitest';
import { contrastRatio, hexToRgb, readableText, WHITE } from './color';
import {
  autoOverlay,
  blendOver,
  chipShowsImage,
  eventImageCss,
  imageLook,
  IMAGE_TEXT_CONTRAST,
  imageKeysInUse,
  lumPercentiles,
  newCalendarImage,
  sameColorWarning,
  sharedColorGroups,
  unusedImageKeys,
  type ImageLum,
} from './eventImage';
import { DEFAULT_THEME, normalizeTheme, type CalendarImage, type Theme } from './theme';

/** A plain picture: everything close to one brightness. */
const plain = (l: number): ImageLum => ({
  p02: l - 0.02,
  p10: l - 0.01,
  p90: l + 0.01,
  p98: l + 0.02,
});
/** A busy picture: deep shadows and bright highlights. */
const busy: ImageLum = { p02: 0.002, p10: 0.03, p90: 0.6, p98: 0.95 };

describe('luminance summary', () => {
  it('percentiles of the pixels', () => {
    const data = Array.from({ length: 100 }, (_, i) => i / 100);
    const p = lumPercentiles(data);
    expect(p.p02).toBeCloseTo(0.02);
    expect(p.p10).toBeCloseTo(0.1);
    expect(p.p90).toBeCloseTo(0.9);
    expect(p.p98).toBeCloseTo(0.98);
  });
});

describe('overlay and text contrast', () => {
  const worst = (lum: ImageLum, tint: string, a: number, ink: string) => {
    const t = hexToRgb(tint)!;
    const i = hexToRgb(ink)!;
    return Math.min(
      contrastRatio(i, blendOver(t, a, lum.p10)),
      contrastRatio(i, blendOver(t, a, lum.p90)),
    );
  };

  it('an overlay of 1 is the tint itself; 0 is the picture', () => {
    expect(blendOver({ r: 10, g: 20, b: 30 }, 1, 0.5)).toEqual({ r: 10, g: 20, b: 30 });
    const gray = blendOver(WHITE, 0, 1);
    expect(gray.r).toBeCloseTo(255);
  });

  it('auto overlay is the lightest that reaches 4.5:1', () => {
    for (const [lum, tint] of [
      [plain(0.2), '#2f5d50'],
      [plain(0.5), '#f4a261'],
      [busy, '#264653'],
      [busy, '#e9c46a'],
    ] as const) {
      const a = autoOverlay(lum, tint);
      const look = imageLook(lum, tint, a);
      expect(look.contrast).toBeGreaterThanOrEqual(IMAGE_TEXT_CONTRAST);
      expect(worst(lum, tint, a, look.ink)).toBeGreaterThanOrEqual(IMAGE_TEXT_CONTRAST);
      if (a > 0) expect(imageLook(lum, tint, a - 0.01).contrast).toBeLessThan(IMAGE_TEXT_CONTRAST);
    }
  });

  it('a busy picture needs more overlay than a plain one', () => {
    expect(autoOverlay(busy, '#2f5d50')).toBeGreaterThan(autoOverlay(plain(0.05), '#2f5d50'));
  });

  it('text is black or white, whichever reads better', () => {
    expect(imageLook(plain(0.9), '#f4e4c1', 0.3).ink).toBe('#1f1f1f');
    expect(imageLook(plain(0.02), '#1b1f1d', 0.3).ink).toBe('#ffffff');
  });

  it('new pictures start at 4.5:1', () => {
    const c = newCalendarImage('img:a', busy, '#264653');
    expect(c).toEqual({
      imageKey: 'img:a',
      focus: [0.5, 0.5],
      overlay: autoOverlay(busy, '#264653'),
      text: 'auto',
    });
  });
});

describe('choosing the text color', () => {
  it('Black or White is used even where the other would read better', () => {
    expect(imageLook(plain(0.02), '#1b1f1d', 0.3, 'dark').ink).toBe('#1f1f1f');
    expect(imageLook(plain(0.9), '#f4e4c1', 0.3, 'light').ink).toBe('#ffffff');
  });
  it('the 4.5:1 overlay is worked out for the chosen color', () => {
    for (const [tint, text] of [
      ['#e9c46a', 'dark'],
      ['#2f5d50', 'light'],
    ] as const) {
      const a = autoOverlay(busy, tint, text);
      const look = imageLook(busy, tint, a, text);
      expect(look.ink).toBe(text === 'dark' ? '#1f1f1f' : '#ffffff');
      expect(look.contrast).toBeGreaterThanOrEqual(IMAGE_TEXT_CONTRAST);
    }
  });
  it('when the chosen color cannot reach 4.5:1, the overlay goes solid and the editor warns', () => {
    // Black on a dark green tint: not enough even fully covered.
    expect(autoOverlay(busy, '#2f5d50', 'dark')).toBe(1);
    expect(imageLook(busy, '#2f5d50', 1, 'dark').contrast).toBeLessThan(IMAGE_TEXT_CONTRAST);
  });
  it('white text on a light picture needs a heavier overlay than black', () => {
    const lum = plain(0.8);
    expect(autoOverlay(lum, '#2f5d50', 'light')).toBeGreaterThan(
      autoOverlay(lum, '#2f5d50', 'dark'),
    );
  });
  it('the stylesheet uses the chosen color', () => {
    const look = imageLook(plain(0.9), '#f4e4c1', 1, 'light');
    const css = eventImageCss({
      key: '#039be5',
      dataUrl: 'data:image/jpeg;base64,AAAA',
      focus: [0.5, 0.5],
      tint: '#f4e4c1',
      overlay: 1,
      look,
    });
    expect(css).toContain('color: #ffffff !important');
  });
});

describe('tiny chips (month view, short events)', () => {
  it('a plain picture stays on tiny chips', () => {
    const lum = plain(0.3);
    const look = imageLook(lum, '#2f5d50', autoOverlay(lum, '#2f5d50'));
    expect(look.tinyShowsImage).toBe(true);
    expect(chipShowsImage('tiny', look)).toBe(true);
  });
  it('a busy picture falls back to the solid overlay color, with readable text', () => {
    const tint = '#2f5d50';
    const look = imageLook(busy, tint, autoOverlay(busy, tint));
    expect(look.tinyShowsImage).toBe(false);
    expect(look.tinyInk).toBe(readableText(hexToRgb(tint)!));
    expect(chipShowsImage('tiny', look)).toBe(false);
    expect(chipShowsImage('short', look)).toBe(true);
    expect(chipShowsImage('tall', look)).toBe(true);
  });
  it('a solid overlay always keeps the picture (it is fully covered)', () => {
    expect(imageLook(busy, '#1b1f1d', 1).tinyShowsImage).toBe(true);
  });
});

describe('stylesheet', () => {
  const rule = (lum: ImageLum) => {
    const tint = '#2f5d50';
    const overlay = autoOverlay(lum, tint);
    return {
      key: '#039be5',
      dataUrl: 'data:image/jpeg;base64,AAAA',
      focus: [0.25, 0.75] as [number, number],
      tint,
      overlay,
      look: imageLook(lum, tint, overlay),
    };
  };
  it('one calendar, keyed on its attribute; the picture appears once', () => {
    const css = eventImageCss(rule(plain(0.3)));
    expect(css).toContain('[data-swatch-cal="039be5"]');
    expect(css.split('data:image/jpeg').length - 1).toBe(1);
    expect(css).toContain('25% 75%');
    expect(css).toContain('padding-box'); // inside the Outline border
    expect(css).toContain("[data-swatch-style='journal']"); // the tape stays on top
    expect(css).not.toContain("[data-swatch-ev='tiny'] {");
  });
  it('busy picture: tiny chips get the solid color', () => {
    const css = eventImageCss(rule(busy));
    expect(css).toContain("[data-swatch-ev='tiny'] { background-color: #2f5d50");
    expect(css).toContain(":not([data-swatch-ev='tiny'])");
  });
});

describe('storage cleanup', () => {
  const ci = (imageKey: string): CalendarImage => ({
    imageKey,
    focus: [0.5, 0.5],
    overlay: 0.4,
    text: 'auto',
  });
  const theme = (images: Record<string, CalendarImage>): Theme => ({
    ...DEFAULT_THEME,
    calendarImages: images,
  });

  it('a picture still in use is kept', () => {
    const stored = { 'img:a': 1, 'img:b': 2 };
    expect(unusedImageKeys(stored, [theme({ '#039be5': ci('img:a') })], 0)).toEqual(['img:b']);
  });
  it('a picture used by another saved theme is kept', () => {
    const stored = { 'img:a': 1, 'img:b': 2 };
    const themes = [theme({ '#039be5': ci('img:a') }), theme({ '#d50000': ci('img:b') })];
    expect(unusedImageKeys(stored, themes, 0)).toEqual([]);
    expect(imageKeysInUse(themes)).toEqual(new Set(['img:a', 'img:b']));
  });
  it('the newest unused pictures stay as "recent"; older ones go', () => {
    const stored = { 'img:old': 1, 'img:mid': 2, 'img:new': 3 };
    expect(unusedImageKeys(stored, [theme({})], 1).sort()).toEqual(['img:mid', 'img:old']);
  });
  it('switching a calendar back to Color frees its picture', () => {
    const stored = { 'img:a': 1 };
    const before = theme({ '#039be5': ci('img:a') });
    const after = { ...before, calendarImages: {} };
    expect(unusedImageKeys(stored, [before], 0)).toEqual([]);
    expect(unusedImageKeys(stored, [after], 0)).toEqual(['img:a']);
  });
  it('never touches background photos', () => {
    expect(unusedImageKeys({ 'bg:x': 1 }, [theme({})], 0)).toEqual([]);
  });
});

describe('calendars sharing a Google color', () => {
  it('groups calendar names by color', () => {
    const groups = sharedColorGroups([
      { name: 'CS 225', key: '#039be5' },
      { name: 'STAT 400', key: '#039be5' },
      { name: 'Gym', key: '#d50000' },
    ]);
    expect(groups).toEqual([{ key: '#039be5', names: ['CS 225', 'STAT 400'] }]);
  });
  it('the warning names them', () => {
    expect(sameColorWarning(['CS 225', 'STAT 400'])).toBe(
      'CS 225 and STAT 400 use the same Google color; change one in Google Calendar to style them separately.',
    );
    expect(sameColorWarning(['A', 'B', 'C'])).toMatch(/^A, B and C use/);
  });
});

describe('theme type', () => {
  it('old themes have no calendar pictures', () => {
    expect(normalizeTheme({ name: 'old' }).calendarImages).toEqual({});
  });
  it('keeps valid entries and drops broken ones', () => {
    const t = normalizeTheme({
      calendarImages: {
        '#039BE5': { imageKey: 'img:a', focus: [2, 0.3], overlay: 0.4 },
        '#33b679': { imageKey: 'img:c', focus: [0.5, 0.5], overlay: 0.2, text: 'light' },
        '#f6bf26': { imageKey: 'img:d', focus: [0.5, 0.5], overlay: 0.2, text: 'purple' },
        '#d50000': { imageKey: 'bg:wrong', focus: [0.5, 0.5], overlay: 0.4, text: 'auto' },
        nothex: { imageKey: 'img:b', focus: [0.5, 0.5], overlay: 0.4, text: 'auto' },
      },
    });
    expect(t.calendarImages).toEqual({
      '#039be5': { imageKey: 'img:a', focus: [1, 0.3], overlay: 0.4, text: 'auto' },
      '#33b679': { imageKey: 'img:c', focus: [0.5, 0.5], overlay: 0.2, text: 'light' },
      '#f6bf26': { imageKey: 'img:d', focus: [0.5, 0.5], overlay: 0.2, text: 'auto' },
    });
  });
});

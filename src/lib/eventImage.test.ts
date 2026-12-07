import { describe, expect, it } from 'vitest';
import { contrastRatio, hexToRgb, INK, rgbToLch, WHITE } from './color';
import {
  autoOverlay,
  blendOver,
  chipShowsImage,
  eventImageCss,
  imageGrid,
  imageLook,
  IMAGE_TEXT_CONTRAST,
  imageKeysInUse,
  lumPercentiles,
  newCalendarImage,
  overlayFor,
  patchRange,
  sameColorWarning,
  sharedColorGroups,
  TITLE_BAR,
  unusedImageKeys,
  wholeRange,
  type ImageGrid,
  type ImageLum,
  type Range,
} from './eventImage';
import { chipSize } from './eventStyles';
import { darkEventFill } from './textColors';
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

const hue = (hex: string) => rgbToLch(hexToRgb(hex)!).h;
const hueGap = (x: string, y: string) => Math.abs(((hue(x) - hue(y) + 540) % 360) - 180);
const R = (lum: ImageLum) => wholeRange(lum);

describe('overlay and title contrast', () => {
  const worst = (r: Range, tint: string, a: number, ink: string) => {
    const t = hexToRgb(tint)!;
    const i = hexToRgb(ink)!;
    return Math.min(
      contrastRatio(i, blendOver(t, a, r.lo)),
      contrastRatio(i, blendOver(t, a, r.hi)),
    );
  };

  it('an overlay of 1 is the tint itself; 0 is the picture', () => {
    expect(blendOver({ r: 10, g: 20, b: 30 }, 1, 0.5)).toEqual({ r: 10, g: 20, b: 30 });
    expect(blendOver(WHITE, 0, 1).r).toBeCloseTo(255);
  });

  it('auto overlay is the lightest that reaches 4.5:1, in both layouts', () => {
    for (const layout of ['titlebar', 'overlay'] as const)
      for (const [lum, tint] of [
        [plain(0.2), '#2f5d50'],
        [plain(0.5), '#f4a261'],
        [busy, '#264653'],
        [busy, '#e9c46a'],
      ] as const) {
        const o = { layout };
        const a = autoOverlay(R(lum), tint, o);
        const look = imageLook(R(lum), tint, a, o);
        expect(look.contrast).toBeGreaterThanOrEqual(IMAGE_TEXT_CONTRAST);
        expect(worst(R(lum), tint, a, look.ink)).toBeGreaterThanOrEqual(IMAGE_TEXT_CONTRAST);
        if (layout === 'titlebar')
          expect(contrastRatio(hexToRgb(look.ink)!, hexToRgb(tint)!)).toBeGreaterThanOrEqual(4.5);
        // One step lighter, no tinted title passes (plain black or white might, but Auto avoids them).
        if (a > 0) {
          const lighter = imageLook(R(lum), tint, a - 0.01, o);
          expect(
            lighter.contrast < IMAGE_TEXT_CONTRAST || ['#ffffff', '#000000'].includes(lighter.ink),
          ).toBe(true);
        }
      }
  });

  it('a busy picture needs more overlay than a plain one', () => {
    expect(autoOverlay(R(busy), '#2f5d50')).toBeGreaterThan(autoOverlay(R(plain(0.05)), '#2f5d50'));
  });

  it('Auto titles are tinted in the calendar hue, not plain black or white', () => {
    for (const [lum, tint] of [
      [plain(0.9), '#e8a0b4'],
      [plain(0.02), '#5b2a3a'],
      [busy, '#e8a0b4'],
    ] as const) {
      const look = imageLook(R(lum), tint, autoOverlay(R(lum), tint), {});
      expect(['#ffffff', '#000000', INK]).not.toContain(look.ink);
      expect(hueGap(look.ink, tint)).toBeLessThan(6);
    }
  });

  it('titles have a faint shadow on the far side', () => {
    const light = imageLook(R(plain(0.02)), '#5b2a3a', 0.3);
    const dark = imageLook(R(plain(0.9)), '#f4e4c1', 0.3);
    expect(light.shadow).toBe('rgb(0 0 0 / 0.4)');
    expect(dark.shadow).toBe('rgb(255 255 255 / 0.4)');
  });

  it('dark mode: the deep, muted fill gets light tinted titles', () => {
    const tint = darkEventFill('#e8a0b4');
    const look = imageLook(R(busy), tint, autoOverlay(R(busy), tint));
    expect(rgbToLch(hexToRgb(look.ink)!).L).toBeGreaterThan(75);
    expect(look.contrast).toBeGreaterThanOrEqual(IMAGE_TEXT_CONTRAST);
  });

  it('new pictures start automatic, at 4.5:1 on the part chips show', () => {
    const img = { lum: busy, width: 600, height: 400 };
    const c = newCalendarImage('img:a', img, '#264653');
    expect(c).toEqual({
      imageKey: 'img:a',
      focus: [0.5, 0.5],
      overlay: autoOverlay(patchRange(img, [0.5, 0.5]), '#264653'),
      overlayAuto: true,
      text: 'auto',
    });
  });

  it('a manual overlay is kept; an automatic one follows tint, layout and text', () => {
    const ci: CalendarImage = {
      imageKey: 'img:a',
      focus: [0.5, 0.5],
      overlay: 0.2,
      overlayAuto: false,
      text: 'auto',
    };
    expect(overlayFor(ci, R(busy), '#264653', {})).toBe(0.2);
    expect(overlayFor({ ...ci, overlayAuto: true }, R(busy), '#264653', {})).toBe(
      autoOverlay(R(busy), '#264653'),
    );
  });
});

describe('choosing Black or White', () => {
  it('is used even where the other would read better', () => {
    expect(imageLook(R(plain(0.02)), '#1b1f1d', 0.3, { text: 'dark' }).ink).toBe(INK);
    expect(imageLook(R(plain(0.9)), '#f4e4c1', 0.3, { text: 'light' }).ink).toBe('#ffffff');
  });
  it('the 4.5:1 overlay is worked out for the chosen color', () => {
    for (const [tint, text] of [
      ['#e9c46a', 'dark'],
      ['#2f5d50', 'light'],
    ] as const) {
      const a = autoOverlay(R(busy), tint, { text, layout: 'overlay' });
      const look = imageLook(R(busy), tint, a, { text, layout: 'overlay' });
      expect(look.ink).toBe(text === 'dark' ? INK : '#ffffff');
      expect(look.contrast).toBeGreaterThanOrEqual(IMAGE_TEXT_CONTRAST);
    }
  });
  it('when the chosen color cannot reach 4.5:1, the overlay goes solid and the editor warns', () => {
    expect(autoOverlay(R(busy), '#2f5d50', { text: 'dark' })).toBe(1);
    expect(imageLook(R(busy), '#2f5d50', 1, { text: 'dark' }).contrast).toBeLessThan(
      IMAGE_TEXT_CONTRAST,
    );
  });
});

describe('contrast is measured on the visible patch', () => {
  /** A 600 × 400 picture: white top half, black bottom half (40 × 26 map). */
  const W = 40;
  const H = 26;
  const split: ImageGrid = {
    w: W,
    h: H,
    data: Array.from({ length: W * H }, (_, i) => (Math.floor(i / W) < H / 2 ? 0.95 : 0.01)),
  };
  const img = { lum: lumPercentiles(split.data), grid: split, width: 600, height: 400 };

  it('wide chips show only the half the focal point is on', () => {
    const top = patchRange(img, [0.5, 0], [4]);
    const bottom = patchRange(img, [0.5, 1], [4]);
    expect(top.lo).toBeGreaterThan(0.9);
    expect(bottom.hi).toBeLessThan(0.05);
    // The whole picture spans black to white.
    expect(wholeRange(img.lum).hi - wholeRange(img.lum).lo).toBeGreaterThan(0.9);
  });
  it('a calm patch needs less overlay than the whole picture would suggest', () => {
    const tint = '#e8a0b4';
    expect(autoOverlay(patchRange(img, [0.5, 0], [4]), tint)).toBeLessThan(
      autoOverlay(wholeRange(img.lum), tint),
    );
  });
  it('the busiest part of the patch counts: a strip of lace widens the range', () => {
    // Left half flat mid-grey; right half fine black/white stripes.
    const lace: ImageGrid = {
      w: W,
      h: H,
      data: Array.from({ length: W * H }, (_, i) => {
        const x = i % W;
        return x < W / 2 ? 0.2 : x % 2 ? 0.9 : 0.02;
      }),
    };
    const r = patchRange(
      { lum: lumPercentiles(lace.data), grid: lace, width: 600, height: 400 },
      [0.5, 0.5],
    );
    expect(r.lo).toBeLessThan(0.05);
    expect(r.hi).toBeGreaterThan(0.85);
  });
  it('pictures stored before the map existed use the whole-picture range', () => {
    expect(patchRange({ lum: busy, width: 600, height: 400 }, [0.5, 0.5])).toEqual(
      wholeRange(busy),
    );
  });
  it('the stored map is small and keeps the brightness', () => {
    const lum = { width: 120, height: 60, data: Float32Array.from({ length: 7200 }, () => 0.25) };
    const g = imageGrid(lum);
    expect(g.w).toBe(40);
    expect(g.h).toBe(20);
    expect(g.data.every((v) => v === 0.25)).toBe(true);
  });
});

describe('small chips keep the plain color', () => {
  it('chip sizes: tall from 48 px, medium from 36, short from 22', () => {
    expect(chipSize(60)).toBe('tall');
    expect(chipSize(48)).toBe('tall');
    expect(chipSize(47)).toBe('medium');
    expect(chipSize(36)).toBe('medium');
    expect(chipSize(35)).toBe('short');
    expect(chipSize(21)).toBe('tiny');
  });
  it('Title bar: tall and medium chips show the picture; short and month chips do not', () => {
    expect(chipShowsImage('tall', 'titlebar')).toBe(true);
    expect(chipShowsImage('medium', 'titlebar')).toBe(true);
    expect(chipShowsImage('short', 'titlebar')).toBe(false);
    expect(chipShowsImage('tiny', 'titlebar')).toBe(false);
  });
  it('Full overlay: only chips an hour or longer (48 px and up)', () => {
    expect(chipShowsImage('tall', 'overlay')).toBe(true);
    expect(chipShowsImage('medium', 'overlay')).toBe(false);
    expect(chipShowsImage('short', 'overlay')).toBe(false);
  });
});

describe('stylesheet', () => {
  const rule = (layout: 'titlebar' | 'overlay', text: 'auto' | 'light' = 'auto') => {
    const tint = '#2f5d50';
    const o = { layout, text };
    const overlay = autoOverlay(R(plain(0.3)), tint, o);
    return {
      key: '#039be5',
      dataUrl: 'data:image/jpeg;base64,AAAA',
      focus: [0.25, 0.75] as [number, number],
      tint,
      overlay,
      layout,
      look: imageLook(R(plain(0.3)), tint, overlay, o),
    };
  };
  it('one calendar, keyed on its attribute; the picture appears once', () => {
    const css = eventImageCss(rule('titlebar'));
    expect(css).toContain('[data-swatch-cal="039be5"]');
    expect(css.split('data:image/jpeg').length - 1).toBe(1);
    expect(css).toContain('25% 75%');
    expect(css).toContain('padding-box'); // inside the Outline border
    expect(css).toContain("[data-swatch-style='journal']"); // the tape stays on top
    expect(css).toContain('text-shadow: 0 0 1px');
  });
  it('Title bar: a strip in the calendar color, on tall and medium chips only', () => {
    const css = eventImageCss(rule('titlebar'));
    expect(css).toContain(`linear-gradient(#2f5d50 0 ${TITLE_BAR}, transparent ${TITLE_BAR})`);
    expect(css).toContain("[data-swatch-ev='medium']");
    expect(css).not.toContain("[data-swatch-ev='short']");
    expect(css).not.toContain("[data-swatch-ev='tiny']");
  });
  it('Full overlay: no strip, tall chips only', () => {
    const css = eventImageCss(rule('overlay'));
    expect(css).not.toContain(TITLE_BAR);
    expect(css).not.toContain("[data-swatch-ev='medium']");
  });
  it('uses the chosen text color', () => {
    expect(eventImageCss(rule('overlay', 'light'))).toContain('color: #ffffff !important');
  });
});

describe('storage cleanup', () => {
  const ci = (imageKey: string): CalendarImage => ({
    imageKey,
    focus: [0.5, 0.5],
    overlay: 0.4,
    overlayAuto: true,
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
      '#039be5': {
        imageKey: 'img:a',
        focus: [1, 0.3],
        overlay: 0.4,
        overlayAuto: true,
        text: 'auto',
      },
      '#33b679': {
        imageKey: 'img:c',
        focus: [0.5, 0.5],
        overlay: 0.2,
        overlayAuto: true,
        text: 'light',
      },
      '#f6bf26': {
        imageKey: 'img:d',
        focus: [0.5, 0.5],
        overlay: 0.2,
        overlayAuto: true,
        text: 'auto',
      },
    });
  });
});

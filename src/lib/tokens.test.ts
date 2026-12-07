import { describe, expect, it } from 'vitest';
import { contrastRatio, hexToRgb, INK, rgbToLch } from './color';
import { GOOGLE_EVENT_COLORS } from './roles';
import {
  buildRecolorCss,
  calendarKeyOf,
  makeToken,
  parseToken,
  tokenColor,
  tokensFor,
  type ColorSample,
  type SampleContext,
} from './tokens';

const c = (hex: string, a = 1) => ({ ...hexToRgb(hex)!, a });
const sample = (s: Partial<ColorSample>): ColorSample => ({
  bg: null,
  borders: [null, null, null, null],
  text: null,
  small: false,
  ...s,
});
const page: SampleContext = {
  inEvent: false,
  calendarKeys: new Set(GOOGLE_EVENT_COLORS),
  frameKey: '#f8fafd',
};
const event: SampleContext = { ...page, inEvent: true };
const names = (s: ColorSample, ctx: SampleContext) => tokensFor(s, ctx).map((t) => t.name);
const roles = { tint: '#e9e4d8', surface: '#f6f1e7', accent: '#c8553d' };

describe('token names', () => {
  it('round-trip, with alpha kept as a suffix', () => {
    const t = makeToken('cbg', c('#039be5', 0.6));
    expect(t.name).toBe('cbg-039be5-60');
    expect(parseToken(t.name)).toEqual(t);
    expect(parseToken('cbg-039be5')).toMatchObject({ key: '#039be5', alpha: 1 });
  });
  it('reject anything else', () => {
    expect(parseToken('xyz-039be5')).toBeNull();
    expect(parseToken('cbg-03')).toBeNull();
    expect(parseToken('cbg-039be5;}')).toBeNull();
  });
  it('calendarKeyOf only answers for calendar tokens', () => {
    expect(calendarKeyOf('cbl-d50000')).toBe('#d50000');
    expect(calendarKeyOf('abg-1a73e8')).toBeNull();
  });
});

describe('tokensFor: inside events', () => {
  it('a filled event: background plus readable text', () => {
    expect(names(sample({ bg: c('#039be5') }), event)).toEqual(['cbg-039be5', 'ctx-039be5']);
  });
  it('an outlined event (declined/tentative): colored border, white fill ignored', () => {
    const s = sample({ bg: c('#ffffff'), borders: [c('#d50000'), c('#d50000'), null, null] });
    expect(names(s, event)).toEqual(['cbt-d50000', 'cbr-d50000']);
  });
  it('an outlined event writes its title in the calendar color, which follows the mapping', () => {
    const s = sample({
      bg: c('#ffffff'),
      text: c('#33b679'),
      borders: [c('#33b679'), null, null, null],
    });
    expect(names(s, event)).toEqual(['cbt-33b679', 'ctc-33b679']);
    expect(tokenColor(makeToken('ctc', c('#33b679')), { '#33b679': '#c8553d' }, roles)).toBe(
      '#c8553d',
    );
  });
  it('white or grey text on events is not a calendar color', () => {
    expect(names(sample({ bg: c('#039be5'), text: c('#ffffff') }), event)).not.toContain(
      'ctc-ffffff',
    );
    expect(names(sample({ text: c('#3c4043') }), event)).toEqual([]);
  });
  it('any custom calendar color counts, not only Google’s eleven', () => {
    expect(names(sample({ bg: c('#9c27b0') }), event)).toContain('cbg-9c27b0');
  });
  it('a faded (past) event keeps its transparency', () => {
    expect(names(sample({ bg: c('#039be5', 0.5) }), event)[0]).toBe('cbg-039be5-50');
  });
});

describe('tokensFor: rest of the page', () => {
  it('a sidebar checkbox in a calendar color is a calendar mark', () => {
    expect(names(sample({ bg: c('#039be5'), small: true }), page)).toEqual(['cbg-039be5']);
  });
  it('a big area in a calendar-like blue is not a calendar mark', () => {
    expect(names(sample({ bg: c('#039be5') }), page)).toEqual(['abg-039be5']);
  });
  it('Google blues become accent: today marker, selection, link text, focus border', () => {
    expect(names(sample({ bg: c('#0b57d0'), small: true }), page)).toEqual(['abg-0b57d0']);
    expect(names(sample({ bg: c('#d3e3fd') }), page)).toEqual(['abg-d3e3fd']);
    expect(names(sample({ text: c('#0b57d0') }), page)).toEqual(['atx-0b57d0']);
    expect(names(sample({ borders: [null, null, c('#1a73e8'), null] }), page)).toEqual([
      'abb-1a73e8',
    ]);
  });
  it('page background becomes tint, panels become surface', () => {
    expect(names(sample({ bg: c('#f8fafd') }), page)).toEqual(['tbg-f8fafd']);
    expect(names(sample({ bg: c('#ffffff') }), page)).toEqual(['sbg-ffffff']);
  });
  it('leaves other colors alone (grid lines, red now-line, grey text)', () => {
    expect(names(sample({ bg: c('#dadce0') }), page)).toEqual([]);
    expect(names(sample({ bg: c('#ea4335'), small: true }), page)).toEqual([]);
    expect(names(sample({ text: c('#3c4043') }), page)).toEqual([]);
  });
});

describe('colors and CSS', () => {
  const mapping = { '#039be5': '#2f5d50' };
  it('calendar tokens take the mapped color; unmapped ones keep Google’s', () => {
    expect(tokenColor(makeToken('cbg', c('#039be5')), mapping, roles)).toBe('#2f5d50');
    expect(tokenColor(makeToken('cbg', c('#d50000')), mapping, roles)).toBeNull();
  });
  it('event titles are tinted in the fill hue and reach 4.5:1 (Classic: white or ink)', () => {
    for (const fill of ['#2f5d50', '#f6f1e7', '#e8a0b4']) {
      const m = { '#039be5': fill };
      const title = tokenColor(makeToken('ctx', c('#039be5')), m, roles)!;
      expect(contrastRatio(hexToRgb(title)!, hexToRgb(fill)!)).toBeGreaterThanOrEqual(4.5);
      expect(['#ffffff', '#000000', INK]).not.toContain(title);
      const hue = (h: string) => rgbToLch(hexToRgb(h)!).h;
      expect(Math.abs(((hue(title) - hue(fill) + 540) % 360) - 180)).toBeLessThan(6);
    }
    const classic = { textStyle: 'classic' as const };
    expect(tokenColor(makeToken('ctx', c('#039be5')), mapping, roles, classic)).toBe('#ffffff');
    expect(
      tokenColor(makeToken('ctx', c('#039be5')), { '#039be5': '#f6f1e7' }, roles, classic),
    ).toBe('#000000');
  });
  it('dark mode: event fills turn deep and muted, with light tinted titles', () => {
    const m = { '#039be5': '#e8a0b4' };
    const fill = tokenColor(makeToken('cbg', c('#039be5')), m, roles, {
      paper: { r: 32, g: 33, b: 36 },
    })!;
    const title = tokenColor(makeToken('ctx', c('#039be5')), m, roles, {
      paper: { r: 32, g: 33, b: 36 },
    })!;
    const L = (h: string) => rgbToLch(hexToRgb(h)!).L;
    expect(L(fill)).toBeLessThanOrEqual(32.5);
    expect(L(title)).toBeGreaterThan(80);
    expect(contrastRatio(hexToRgb(title)!, hexToRgb(fill)!)).toBeGreaterThanOrEqual(4.5);
  });
  it('alpha carries over', () => {
    expect(tokenColor(makeToken('cbg', c('#039be5', 0.5)), mapping, roles)).toBe(
      'rgb(47 93 80 / 0.5)',
    );
  });
  it('calendar fills carry the event-style variables, from Google’s color when unassigned', () => {
    const css = buildRecolorCss(
      [makeToken('cbg', c('#039be5')), makeToken('cbg', c('#d50000'))],
      mapping,
      roles,
      'data-x',
    );
    expect(css).toContain('[data-x~="cbg-039be5"] { --swatch-c: #2f5d50; ');
    expect(css).toContain('[data-x~="cbg-d50000"] { --swatch-c: #d50000; ');
    expect(css).not.toContain('cbg-d50000"] { background-color');
  });
  it('builds one !important rule per token, skipping unassigned calendars', () => {
    const css = buildRecolorCss(
      [
        makeToken('cbg', c('#039be5')),
        makeToken('ctx', c('#039be5')),
        makeToken('cbl', c('#d50000')),
        makeToken('abg', c('#0b57d0')),
      ],
      mapping,
      roles,
      'data-x',
    );
    expect(css).toContain('[data-x~="cbg-039be5"] { background-color: #2f5d50 !important; }');
    expect(css).toMatch(
      /\[data-x~="ctx-039be5"\], \[data-x~="ctx-039be5"\] \* \{ color: #[0-9a-f]{6}/,
    );
    expect(css).not.toContain('d50000');
    expect(css).toMatch(
      /\[data-x~="abg-0b57d0"\] \{ background-color: #[0-9a-f]{6} !important; \}/,
    );
  });
});

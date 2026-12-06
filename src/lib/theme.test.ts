import { describe, expect, it } from 'vitest';
import { DEFAULT_THEME, LIMITS, REGIONS, normalizeBackground, normalizeTheme } from './theme';

describe('normalizeTheme', () => {
  it('returns defaults for junk', () => {
    expect(normalizeTheme(undefined)).toEqual(DEFAULT_THEME);
    expect(normalizeTheme('nope')).toEqual(DEFAULT_THEME);
    expect(normalizeTheme([1, 2])).toEqual(DEFAULT_THEME);
  });

  it('does not share the default object', () => {
    const t = normalizeTheme(null);
    t.roles.accent = '#000000';
    expect(DEFAULT_THEME.roles.accent).not.toBe('#000000');
  });

  it('keeps valid fields and repairs bad ones', () => {
    const t = normalizeTheme({
      name: 'Soft Matcha',
      harmony: 'triadic',
      mood: 'neon',
      palette: ['#AABBCC', 'red', '#123456'],
      eventStyle: 'pill',
      calendarColors: { '#039BE5': '#AABBCC', '#zzzzzz': '#000000' },
    });
    expect(t.name).toBe('Soft Matcha');
    expect(t.harmony).toBe('triadic');
    expect(t.mood).toBe('vivid');
    expect(t.palette).toEqual(['#aabbcc', '#123456']);
    expect(t.eventStyle).toBe('pill');
    expect(t.calendarColors).toEqual({ '#039be5': '#aabbcc' });
  });
});

describe('normalizeTheme: removed styles', () => {
  it('a saved theme with the removed Sticker style falls back to Default', () => {
    expect(normalizeTheme({ eventStyle: 'sticker' }).eventStyle).toBe('default');
  });
});

describe('normalizeTheme: harmony fields', () => {
  it('keeps valid picture colors, locks and reshuffle number', () => {
    const t = normalizeTheme({
      extracted: [
        { hex: '#AABBCC', share: 0.6 },
        { hex: 'red', share: 1 },
        { hex: '#123456', share: 7 },
      ],
      locked: [3, 3, 1, -1, 9, 2.5, 'x'],
      variant: 42,
      colorblindCheck: true,
    });
    expect(t.extracted).toEqual([
      { hex: '#aabbcc', share: 0.6 },
      { hex: '#123456', share: 1 },
    ]);
    expect(t.locked).toEqual([1, 3]);
    expect(t.variant).toBe(42);
    expect(t.colorblindCheck).toBe(true);
  });
  it('repairs bad values', () => {
    const t = normalizeTheme({ extracted: 'x', locked: {}, variant: 1.5, colorblindCheck: 'yes' });
    expect(t).toMatchObject({ extracted: [], locked: [], variant: 0, colorblindCheck: false });
  });
});

describe('normalizeBackground', () => {
  it('null stays null', () => {
    expect(normalizeBackground(null)).toBeNull();
  });

  it('clamps numbers and rejects unknown placements', () => {
    const bg = normalizeBackground({
      imageKey: 'bg:abc',
      focus: [2, -1],
      blur: -3,
      placement: 'ceiling',
      backing: { grid: { color: '#ABCDEF', opacity: 5, auto: false }, topbar: { color: 'red' } },
    })!;
    expect(bg.focus).toEqual([1, 0]);
    expect(bg.blur).toBe(0);
    expect(bg.placement).toBe('grid');
    expect(bg.backing.grid).toEqual({ color: '#abcdef', opacity: 1, auto: false });
    expect(bg.backing.topbar.color).toBe('auto');
    expect(bg.blur).toBeLessThanOrEqual(LIMITS.blurMax);
  });

  it('migrates an old theme: its one dim goes to every region', () => {
    const bg = normalizeBackground({
      imageKey: 'bg:abc',
      focus: [0.5, 0.5],
      dim: 0.6,
      blur: 6,
      placement: 'frame',
      auto: false,
    })!;
    for (const r of REGIONS)
      expect(bg.backing[r]).toEqual({ color: 'auto', opacity: 0.6, auto: false });
    expect(bg).toMatchObject({ backingSame: true, blur: 6, blurAuto: false, placement: 'frame' });
    expect(bg).not.toHaveProperty('dim');
    expect(bg).not.toHaveProperty('auto');
  });

  it('an old theme with auto on stays automatic', () => {
    const bg = normalizeBackground({ dim: 0.2, auto: true })!;
    expect(bg.backing.grid).toMatchObject({ auto: true, opacity: 0.2 });
    expect(bg.blurAuto).toBe(true);
  });

  it('drops image keys that are not ours', () => {
    expect(normalizeBackground({ imageKey: 'activeTheme' })?.imageKey).toBeUndefined();
  });
});

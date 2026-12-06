import { describe, expect, it } from 'vitest';
import { DEFAULT_THEME, LIMITS, normalizeBackground, normalizeTheme } from './theme';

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

describe('normalizeBackground', () => {
  it('null stays null', () => {
    expect(normalizeBackground(null)).toBeNull();
  });

  it('clamps numbers and rejects unknown placements', () => {
    const bg = normalizeBackground({
      imageKey: 'bg:abc',
      focus: [2, -1],
      dim: 5,
      blur: -3,
      placement: 'ceiling',
      auto: false,
    })!;
    expect(bg).toEqual({
      imageKey: 'bg:abc',
      focus: [1, 0],
      dim: LIMITS.dimMax,
      blur: 0,
      placement: 'grid',
      auto: false,
    });
  });

  it('drops image keys that are not ours', () => {
    expect(normalizeBackground({ imageKey: 'activeTheme' })?.imageKey).toBeUndefined();
  });
});

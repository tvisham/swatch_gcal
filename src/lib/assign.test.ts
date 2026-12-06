import { describe, expect, it } from 'vitest';
import { assignColors, byBusiest, remapToPalette, shuffleColors } from './assign';

const palette = ['#aa0000', '#00aa00', '#0000aa'];

describe('assignColors', () => {
  it('busiest calendars get palette colors in order', () => {
    const seen = [
      { key: '#039be5', count: 3 },
      { key: '#d50000', count: 9 },
      { key: '#33b679', count: 5 },
    ];
    expect(assignColors(seen, palette, {})).toEqual({
      '#d50000': '#aa0000',
      '#33b679': '#00aa00',
      '#039be5': '#0000aa',
    });
  });
  it('keeps existing choices and gives newcomers the least-used color', () => {
    const out = assignColors(
      [
        { key: '#d50000', count: 9 },
        { key: '#039be5', count: 1 },
      ],
      palette,
      { '#d50000': '#aa0000' },
    );
    expect(out).toEqual({ '#d50000': '#aa0000', '#039be5': '#00aa00' });
  });
  it('drops assignments to colors no longer in the palette', () => {
    expect(assignColors([], palette, { '#d50000': '#123456' })).toEqual({});
  });
  it('cycles when there are more calendars than colors', () => {
    const seen = ['#1', '#2', '#3', '#4'].map((k, i) => ({ key: k, count: 10 - i }));
    expect(Object.values(assignColors(seen, palette, {}))).toEqual([
      '#aa0000',
      '#00aa00',
      '#0000aa',
      '#aa0000',
    ]);
  });
  it('is deterministic regardless of input order (two tabs agree)', () => {
    const seen = [
      { key: '#b', count: 2 },
      { key: '#a', count: 2 },
    ];
    expect(assignColors(seen, palette, {})).toEqual(assignColors([...seen].reverse(), palette, {}));
    expect(byBusiest(seen).map((s) => s.key)).toEqual(['#a', '#b']);
  });
  it('an empty palette assigns nothing', () => {
    expect(assignColors([{ key: '#d50000', count: 1 }], [], {})).toEqual({});
  });
});

describe('shuffleColors', () => {
  const keys = ['#d50000', '#33b679', '#039be5'];
  const current = { '#d50000': '#aa0000', '#33b679': '#00aa00', '#039be5': '#0000aa' };
  it('changes the mapping, using only palette colors, distinct while there are enough', () => {
    const out = shuffleColors(keys, palette, current, 7);
    expect(out).not.toEqual(current);
    expect(new Set(Object.values(out)).size).toBe(3);
    for (const v of Object.values(out)) expect(palette).toContain(v);
  });
  it('is repeatable for a seed', () => {
    expect(shuffleColors(keys, palette, current, 3)).toEqual(
      shuffleColors(keys, palette, current, 3),
    );
  });
  it('keeps other calendars it was not asked about', () => {
    const out = shuffleColors(['#d50000'], palette, { ...current, '#zz': '#aa0000' }, 1);
    expect(out['#zz']).toBe('#aa0000');
  });
});

describe('remapToPalette', () => {
  it('moves each calendar to the same slot of the new palette', () => {
    const mapping = { '#d50000': '#aa0000', '#33b679': '#0000aa' };
    expect(remapToPalette(mapping, palette, ['#111111', '#222222', '#333333'])).toEqual({
      '#d50000': '#111111',
      '#33b679': '#333333',
    });
  });
  it('drops calendars whose slot is gone', () => {
    expect(remapToPalette({ '#d50000': '#0000aa' }, palette, ['#111111'])).toEqual({});
  });
});

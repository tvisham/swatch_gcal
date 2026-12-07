import { describe, expect, it } from 'vitest';
import {
  addTheme,
  applySaved,
  duplicate,
  EMPTY_LIBRARY,
  FIRST_THEME_ID,
  FIRST_THEME_NAME,
  FULL_MESSAGE,
  hasUnsavedChanges,
  imagesToDelete,
  lookKey,
  MAX_SAVED_THEMES,
  migrateLegacy,
  overwrite,
  referencedImages,
  remove,
  rename,
  restore,
  sameLook,
  saveAsNew,
  type Library,
} from './library';
import { PRESETS, themeFromPreset } from './presets';
import { DEFAULT_BACKGROUND, DEFAULT_THEME, normalizeTheme, type Theme } from './theme';

const look = (patch: Partial<Theme> = {}): Theme => ({
  ...structuredClone(DEFAULT_THEME),
  name: 'Matcha',
  palette: ['#2f5d50', '#a7c4a0', '#e9e4d8', '#c8553d', '#1b1f1d'],
  roles: { tint: '#e9e4d8', surface: '#ffffff', accent: '#c8553d' },
  calendarColors: { '#039be5': '#2f5d50', '#d50000': '#c8553d' },
  calendarImages: {
    '#039be5': {
      imageKey: 'img:cs',
      focus: [0.3, 0.6],
      overlay: 0.55,
      overlayAuto: true,
      text: 'light',
    },
  },
  background: {
    ...structuredClone(DEFAULT_BACKGROUND),
    imageKey: 'bg:matcha',
    placement: 'peek',
    focus: [0.2, 0.8],
    blur: 6,
    blurAuto: false,
  },
  harmony: 'analogous',
  mood: 'pastel',
  eventStyle: 'journal',
  ...patch,
});

let n = 0;
const opts = (name: string) => ({
  id: `id${++n}`,
  name,
  thumb: 'data:image/jpeg;base64,AA',
  now: n,
});

describe('save and apply', () => {
  it('save → apply gives the identical look', () => {
    const t = look();
    const lib = saveAsNew(EMPTY_LIBRARY, t, opts('Matcha'));
    const id = lib.order[0];
    const applied = applySaved(lib, id)!;
    expect(applied.theme).toEqual(normalizeTheme(t));
    expect(sameLook(applied.theme, t)).toBe(true);
    expect(applied.lib.activeId).toBe(id);
  });
  it('a saved theme keeps every part of the look', () => {
    const t = look();
    const saved = saveAsNew(EMPTY_LIBRARY, t, opts('Matcha')).themes[`id${n}`].theme;
    expect(saved.background).toEqual(t.background);
    expect(saved.calendarImages).toEqual(t.calendarImages);
    expect(saved.calendarColors).toEqual(t.calendarColors);
    expect([saved.palette, saved.harmony, saved.mood, saved.eventStyle]).toEqual([
      t.palette,
      t.harmony,
      t.mood,
      t.eventStyle,
    ]);
  });
  it('the saved copy is independent of later edits', () => {
    const t = look();
    const lib = saveAsNew(EMPTY_LIBRARY, t, opts('Matcha'));
    t.palette[0] = '#000000';
    t.background!.focus[0] = 0.9;
    expect(lib.themes[lib.order[0]].theme.palette[0]).toBe('#2f5d50');
    expect(lib.themes[lib.order[0]].theme.background!.focus[0]).toBe(0.2);
  });
  it('Save overwrites the theme in use and keeps its name', () => {
    let lib = saveAsNew(EMPTY_LIBRARY, look(), opts('Matcha'));
    const id = lib.order[0];
    lib = overwrite(lib, id, look({ eventStyle: 'pill', name: 'whatever' }), '', 99);
    expect(lib.themes[id].theme.eventStyle).toBe('pill');
    expect(lib.themes[id].name).toBe('Matcha');
    expect(lib.themes[id].thumb).toBe('data:image/jpeg;base64,AA'); // kept when no new one
    expect(lib.themes[id].updated).toBe(99);
  });
  it('Save as new adds a theme, makes it the one in use, and keeps names distinct', () => {
    let lib = saveAsNew(EMPTY_LIBRARY, look(), opts('Matcha'));
    lib = saveAsNew(lib, look({ mood: 'dark' }), opts('Matcha'));
    expect(lib.order).toHaveLength(2);
    expect(lib.activeId).toBe(lib.order[1]);
    expect(lib.themes[lib.order[1]].name).toBe('Matcha 2');
  });
  it('stops at 50 themes with a clear message', () => {
    let lib: Library = EMPTY_LIBRARY;
    for (let i = 0; i < MAX_SAVED_THEMES; i++) lib = saveAsNew(lib, look(), opts(`T${i}`));
    expect(() => saveAsNew(lib, look(), opts('one more'))).toThrow(FULL_MESSAGE);
    expect(() => duplicate(lib, lib.order[0], 'dup', 1)).toThrow(FULL_MESSAGE);
  });
});

describe('rename, duplicate, delete, undo', () => {
  const base = () => {
    let lib = saveAsNew(EMPTY_LIBRARY, look(), opts('Matcha'));
    lib = saveAsNew(lib, look({ mood: 'dark' }), opts('Night'));
    return lib;
  };
  it('rename changes the name (trimmed, distinct), not the look', () => {
    const lib = base();
    const [a, b] = lib.order;
    const r = rename(lib, a, '  Green tea  ', 5);
    expect(r.themes[a].name).toBe('Green tea');
    expect(r.themes[a].theme.name).toBe('Green tea');
    expect(sameLook(r.themes[a].theme, lib.themes[a].theme)).toBe(true);
    expect(rename(lib, a, 'Night', 5).themes[a].name).toBe('Night 2');
    expect(rename(lib, b, '   ', 5).themes[b].name).toBe('Night');
  });
  it('duplicate puts a copy right after the original, not in use', () => {
    const lib = base();
    const [a, b] = lib.order;
    const d = duplicate(lib, a, 'copy1', 7);
    expect(d.order).toEqual([a, 'copy1', b]);
    expect(d.themes.copy1.name).toBe('Matcha copy');
    expect(sameLook(d.themes.copy1.theme, lib.themes[a].theme)).toBe(true);
    expect(d.activeId).toBe(lib.activeId);
  });
  it('delete then undo restores the theme in its place', () => {
    const lib = base();
    const [a, b] = lib.order;
    const { lib: gone, removed } = remove(lib, a);
    expect(gone.order).toEqual([b]);
    expect(gone.themes[a]).toBeUndefined();
    expect(restore(gone, removed!)).toEqual(lib);
  });
  it('deleting the theme in use clears it; undo makes it in use again', () => {
    const lib = base();
    const active = lib.activeId!;
    const { lib: gone, removed } = remove(lib, active);
    expect(gone.activeId).toBeNull();
    expect(restore(gone, removed!).activeId).toBe(active);
  });
});

describe('unsaved changes', () => {
  const lib = saveAsNew(EMPTY_LIBRARY, look(), opts('Matcha'));
  it('none right after applying', () => {
    expect(hasUnsavedChanges(lib, applySaved(lib, lib.order[0])!.theme)).toBe(false);
  });
  it('any change to the look counts', () => {
    const t = look();
    expect(hasUnsavedChanges(lib, { ...t, eventStyle: 'pill' })).toBe(true);
    expect(hasUnsavedChanges(lib, { ...t, palette: [...t.palette].reverse() })).toBe(true);
    expect(
      hasUnsavedChanges(lib, { ...t, background: { ...t.background!, focus: [0.5, 0.5] } }),
    ).toBe(true);
    expect(
      hasUnsavedChanges(lib, {
        ...t,
        calendarImages: { '#039be5': { ...t.calendarImages['#039be5'], overlay: 0.7 } },
      }),
    ).toBe(true);
  });
  it('the name and the order of keys do not', () => {
    const t = look();
    expect(hasUnsavedChanges(lib, { ...t, name: 'Other' })).toBe(false);
    const reordered = { ...t, calendarColors: { '#d50000': '#c8553d', '#039be5': '#2f5d50' } };
    expect(lookKey(reordered)).toBe(lookKey(t));
  });
  it('no saved theme in use: nothing to compare with', () => {
    expect(hasUnsavedChanges({ ...lib, activeId: null }, look({ mood: 'dark' }))).toBe(false);
  });
});

describe('image cleanup', () => {
  const active = look();
  const savedA = look({
    background: { ...DEFAULT_BACKGROUND, imageKey: 'bg:a' },
    calendarImages: {
      '#d50000': {
        imageKey: 'img:a',
        focus: [0.5, 0.5],
        overlay: 0.4,
        overlayAuto: true,
        text: 'auto',
      },
    },
  });
  const deletedB = look({
    background: { ...DEFAULT_BACKGROUND, imageKey: 'bg:b' },
    calendarImages: {},
  });
  const photos = ['bg:matcha', 'bg:a', 'bg:b', 'bg:orphan'];
  const events = { 'img:cs': 1, 'img:a': 2, 'img:r1': 10, 'img:r2': 9, 'img:old': 3 };

  it('lists every photo and picture a theme uses', () => {
    expect(referencedImages([active, savedA])).toEqual(
      new Set(['bg:matcha', 'img:cs', 'bg:a', 'img:a']),
    );
  });
  it('never deletes what the active theme, any saved theme or an undoable delete uses', () => {
    const gone = imagesToDelete(photos, events, [active, savedA, deletedB], 2);
    for (const k of ['bg:matcha', 'bg:a', 'bg:b', 'img:cs', 'img:a']) expect(gone).not.toContain(k);
  });
  it('keeps the recent row; deletes only true orphans', () => {
    const gone = imagesToDelete(photos, events, [active, savedA, deletedB], 2);
    expect(gone.sort()).toEqual(['bg:orphan', 'img:old']);
  });
  it('once the undo window is over, the deleted theme’s photo can go', () => {
    expect(imagesToDelete(photos, events, [active, savedA], 2)).toContain('bg:b');
  });
  it('a photo shared by two saved themes stays until neither uses it', () => {
    const shared = look({ background: { ...DEFAULT_BACKGROUND, imageKey: 'bg:a' } });
    expect(imagesToDelete(['bg:a'], {}, [shared], 0)).toEqual([]);
    expect(imagesToDelete(['bg:a'], {}, [look()], 0)).toEqual(['bg:a']);
  });
});

describe('migrating old data', () => {
  it('the single theme saved before My themes becomes "My first theme"', () => {
    const old = { ...look(), name: 'whatever' };
    const lib = migrateLegacy(old, 42);
    expect(lib.order).toEqual([FIRST_THEME_ID]);
    expect(lib.activeId).toBe(FIRST_THEME_ID);
    const saved = lib.themes[FIRST_THEME_ID];
    expect(saved.name).toBe(FIRST_THEME_NAME);
    expect(sameLook(saved.theme, old)).toBe(true);
    expect(hasUnsavedChanges(lib, normalizeTheme(old))).toBe(false);
  });
  it('old data with the old single dim still migrates', () => {
    const lib = migrateLegacy(
      { palette: ['#123456'], background: { imageKey: 'bg:x', dim: 0.6, auto: false } },
      1,
    );
    expect(lib.themes[FIRST_THEME_ID].theme.background?.backing.grid.opacity).toBe(0.6);
  });
  it('a fresh install (nothing chosen yet) starts with an empty list', () => {
    expect(migrateLegacy(undefined, 1)).toEqual(EMPTY_LIBRARY);
    expect(migrateLegacy(DEFAULT_THEME, 1)).toEqual(EMPTY_LIBRARY);
  });
});

describe('presets', () => {
  it('six presets, each a full look with its own name', () => {
    expect(PRESETS).toHaveLength(6);
    expect(new Set(PRESETS.map((p) => p.id)).size).toBe(6);
    for (const p of PRESETS) {
      expect(p.theme.palette.length).toBeGreaterThanOrEqual(5);
      expect(p.theme.name).toBe(p.name);
    }
  });
  it('duplicating a preset adds an editable copy to My themes, not in use', () => {
    const p = PRESETS[0];
    const lib = addTheme(EMPTY_LIBRARY, p.theme, opts(p.name), false);
    expect(lib.themes[lib.order[0]].name).toBe(p.name);
    expect(lib.activeId).toBeNull();
    expect(sameLook(lib.themes[lib.order[0]].theme, p.theme)).toBe(true);
  });
  it('applying a preset keeps the photo and calendar pictures and calendar slots', () => {
    const current = look();
    const t = themeFromPreset(PRESETS[1], current);
    expect(t.background).toEqual(current.background);
    expect(t.calendarImages).toEqual(current.calendarImages);
    expect(t.palette).toEqual(PRESETS[1].theme.palette);
    expect(t.calendarColors['#039be5']).toBe(t.palette[0]);
    expect(t.calendarColors['#d50000']).toBe(t.palette[3]);
  });
});

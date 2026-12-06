/**
 * "My themes": saved looks the user can switch between. Pure functions over a `Library` value;
 * storage.ts loads and writes it (each theme under `theme:<id>` in chrome.storage.local, plus an
 * index with the order and the active id).
 */
import { EVENT_IMAGE_PREFIX, unusedImageKeys } from './eventImage';
import { normalizeTheme, type Theme } from './theme';

export const MAX_SAVED_THEMES = 50;
export const THEME_PREFIX = 'theme:';
export const FULL_MESSAGE = `You have ${MAX_SAVED_THEMES} saved themes, the most Swatch keeps. Delete one to save another.`;
export const FIRST_THEME_NAME = 'My first theme';
/** Id of the theme made from data saved before My themes existed (fixed, so migrating twice is harmless). */
export const FIRST_THEME_ID = 'first';
const NAME_MAX = 60;

export type SavedTheme = {
  id: string;
  name: string;
  theme: Theme;
  /** Small JPEG preview (data URL), about 240 px wide; '' until one is made. */
  thumb: string;
  created: number;
  updated: number;
};

export type Library = {
  /** Saved theme ids, in the order shown. */
  order: string[];
  /** The saved theme last applied (or saved), or null. */
  activeId: string | null;
  themes: Record<string, SavedTheme>;
};

export const EMPTY_LIBRARY: Library = { order: [], activeId: null, themes: {} };

export class LibraryError extends Error {}

/** JSON with object keys sorted, so equal values give equal strings. */
function stable(v: unknown): string {
  if (Array.isArray(v)) return `[${v.map(stable).join(',')}]`;
  if (v && typeof v === 'object')
    return `{${Object.keys(v)
      .sort()
      .map((k) => `${JSON.stringify(k)}:${stable((v as Record<string, unknown>)[k])}`)
      .join(',')}}`;
  return JSON.stringify(v) ?? 'null';
}

/** Everything that makes the look, as a comparable string (the name is not part of the look). */
export function lookKey(t: Theme): string {
  return stable({ ...normalizeTheme(t), name: '' });
}

export const sameLook = (a: Theme, b: Theme) => lookKey(a) === lookKey(b);

const cleanName = (name: string, fallback: string) => {
  const n = name
    .replace(/\p{Cc}/gu, '')
    .trim()
    .slice(0, NAME_MAX);
  return n || fallback;
};

/** `base`, or `base 2`, `base 3`, ... so names in the list stay distinct. */
export function uniqueName(lib: Library, base: string): string {
  const taken = new Set(lib.order.map((id) => lib.themes[id]?.name.toLowerCase()));
  const clean = cleanName(base, 'Untitled');
  if (!taken.has(clean.toLowerCase())) return clean;
  for (let i = 2; ; i++) {
    const n = `${clean.slice(0, NAME_MAX - 4)} ${i}`;
    if (!taken.has(n.toLowerCase())) return n;
  }
}

type NewOpts = { id: string; name: string; thumb: string; now: number };

/**
 * Adds a theme to the list (after `after`, or at the end). `makeActive` marks it as the theme in
 * use. Throws a LibraryError when the list is full.
 */
export function addTheme(
  lib: Library,
  theme: Theme,
  { id, name, thumb, now }: NewOpts,
  makeActive: boolean,
  after?: string,
): Library {
  if (lib.order.length >= MAX_SAVED_THEMES) throw new LibraryError(FULL_MESSAGE);
  const n = uniqueName(lib, name);
  const saved: SavedTheme = {
    id,
    name: n,
    theme: { ...structuredClone(normalizeTheme(theme)), name: n },
    thumb,
    created: now,
    updated: now,
  };
  const at = after ? lib.order.indexOf(after) : -1;
  const order =
    at >= 0 ? [...lib.order.slice(0, at + 1), id, ...lib.order.slice(at + 1)] : [...lib.order, id];
  return {
    order,
    activeId: makeActive ? id : lib.activeId,
    themes: { ...lib.themes, [id]: saved },
  };
}

/** "Save as new": the current look becomes a new saved theme, and the one in use. */
export const saveAsNew = (lib: Library, theme: Theme, opts: NewOpts) =>
  addTheme(lib, theme, opts, true);

/** "Save": overwrites a saved theme with the current look (keeping its name). */
export function overwrite(
  lib: Library,
  id: string,
  theme: Theme,
  thumb: string,
  now: number,
): Library {
  const old = lib.themes[id];
  if (!old) throw new LibraryError('That theme is gone.');
  const saved: SavedTheme = {
    ...old,
    theme: { ...structuredClone(normalizeTheme(theme)), name: old.name },
    thumb: thumb || old.thumb,
    updated: now,
  };
  return { ...lib, activeId: id, themes: { ...lib.themes, [id]: saved } };
}

export function rename(lib: Library, id: string, name: string, now: number): Library {
  const old = lib.themes[id];
  if (!old) return lib;
  const others = { ...lib, order: lib.order.filter((x) => x !== id) };
  const n = uniqueName(others, cleanName(name, old.name));
  if (n === old.name) return lib;
  return {
    ...lib,
    themes: {
      ...lib.themes,
      [id]: { ...old, name: n, theme: { ...old.theme, name: n }, updated: now },
    },
  };
}

/** A copy right after the original, named "<name> copy". The copy is not applied. */
export function duplicate(lib: Library, id: string, newId: string, now: number): Library {
  const old = lib.themes[id];
  if (!old) return lib;
  return addTheme(
    lib,
    old.theme,
    { id: newId, name: `${old.name} copy`, thumb: old.thumb, now },
    false,
    id,
  );
}

export type Removed = { saved: SavedTheme; index: number; wasActive: boolean };

/** Takes a theme out of the list; keep `removed` to undo. */
export function remove(lib: Library, id: string): { lib: Library; removed: Removed | null } {
  const saved = lib.themes[id];
  if (!saved) return { lib, removed: null };
  const themes = { ...lib.themes };
  delete themes[id];
  return {
    lib: {
      order: lib.order.filter((x) => x !== id),
      activeId: lib.activeId === id ? null : lib.activeId,
      themes,
    },
    removed: { saved, index: lib.order.indexOf(id), wasActive: lib.activeId === id },
  };
}

/** Undo for `remove`: puts the theme back where it was. */
export function restore(lib: Library, r: Removed): Library {
  if (lib.themes[r.saved.id]) return lib;
  const order = [...lib.order];
  order.splice(Math.min(r.index, order.length), 0, r.saved.id);
  return {
    order,
    activeId: r.wasActive && lib.activeId === null ? r.saved.id : lib.activeId,
    themes: { ...lib.themes, [r.saved.id]: r.saved },
  };
}

/** Applying a saved theme: the theme to make active, and the library marking it in use. */
export function applySaved(lib: Library, id: string): { lib: Library; theme: Theme } | null {
  const saved = lib.themes[id];
  if (!saved) return null;
  return { lib: { ...lib, activeId: id }, theme: structuredClone(saved.theme) };
}

/** True when the look in use differs from the saved theme it came from. */
export function hasUnsavedChanges(lib: Library, active: Theme): boolean {
  const saved = lib.activeId ? lib.themes[lib.activeId] : undefined;
  return Boolean(saved) && !sameLook(saved!.theme, active);
}

/** Whether a theme is worth keeping (has colors or a photo; a fresh install has neither). */
const hasLook = (t: Theme) => t.palette.length > 0 || Boolean(t.background?.imageKey);

/**
 * Before My themes, there was only the active theme. The first time the library is read, that
 * theme becomes a saved theme called "My first theme" (if there is anything to keep).
 */
export function migrateLegacy(rawActive: unknown, now: number): Library {
  if (rawActive === undefined || rawActive === null) return EMPTY_LIBRARY;
  const theme = normalizeTheme(rawActive);
  if (!hasLook(theme)) return EMPTY_LIBRARY;
  return saveAsNew(EMPTY_LIBRARY, theme, {
    id: FIRST_THEME_ID,
    name: FIRST_THEME_NAME,
    thumb: '',
    now,
  });
}

/** Every photo (`bg:`) and event picture (`img:`) the given themes use. */
export function referencedImages(themes: Theme[]): Set<string> {
  const keys = new Set<string>();
  for (const t of themes) {
    if (t.background?.imageKey) keys.add(t.background.imageKey);
    for (const c of Object.values(t.calendarImages)) keys.add(c.imageKey);
  }
  return keys;
}

/**
 * Stored pictures that can be deleted: photos no theme uses, and event pictures no theme uses
 * except the newest `keepRecent` (the editor's "recent" row). `themes` must hold the active theme,
 * every saved theme, and any deleted theme that can still be undone.
 */
export function imagesToDelete(
  photoKeys: string[],
  eventImages: Record<string, number>,
  themes: Theme[],
  keepRecent: number,
): string[] {
  const used = referencedImages(themes);
  const photos = photoKeys.filter((k) => k.startsWith('bg:') && !used.has(k));
  const events = unusedImageKeys(
    Object.fromEntries(
      Object.entries(eventImages).filter(([k]) => k.startsWith(EVENT_IMAGE_PREFIX)),
    ),
    themes,
    keepRecent,
  );
  return [...photos, ...events];
}

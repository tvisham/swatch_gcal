/**
 * Typed wrappers around chrome.storage.
 * - `activeTheme` (sync): the current Theme, without the photo.
 * - `enabled` (sync): false after "Back to Google default"; the theme is kept for switching back on.
 * - `bg:<id>` (local): the photo itself, shrunk.
 * - `bgAuto` (local): what auto readability picked on the open calendar, for the options page to show.
 * - `img:<id>` (local): an event picture (one calendar's events), shrunk to 600 px wide.
 * - `eventImages` (local): index of event pictures -> when each was added (for "recent").
 * - `calendarNames` (local): calendar names and Google colors read from the calendar page.
 * - `theme:<id>` (local): one saved theme of My themes, with its thumbnail.
 * - `themeIndex` (local): the order of My themes and which one is in use.
 *
 * Saved themes live in local storage, not sync: they point at photos that exist only on this
 * computer.
 */
import { EVENT_IMAGE_PREFIX, isStoredEventImage, type StoredEventImage } from './eventImage';
import {
  applySaved,
  imagesToDelete,
  migrateLegacy,
  THEME_PREFIX,
  type Library,
  type SavedTheme,
} from './library';
import { isStoredImage, type StoredImage } from './image';
import type { PhotoRange } from './backing';
import type { CheckResult } from './readabilityScan';
import type { Scheme } from './surface';
import { normalizeTheme, type Placement, type Region, type Theme } from './theme';

export const KEYS = {
  activeTheme: 'activeTheme',
  enabled: 'enabled',
  bgAuto: 'bgAuto',
  eventImages: 'eventImages',
  calendarNames: 'calendarNames',
  themeIndex: 'themeIndex',
  textAuto: 'textAuto',
  checkRequest: 'checkRequest',
  checkResult: 'checkResult',
} as const;
/** Unused event pictures kept for the "recent" list. */
export const RECENT_EVENT_IMAGES = 6;
export const IMAGE_PREFIX = 'bg:';

export async function getActiveTheme(): Promise<Theme> {
  const r = await chrome.storage.sync.get(KEYS.activeTheme);
  return normalizeTheme(r[KEYS.activeTheme]);
}

export async function setActiveTheme(theme: Theme): Promise<void> {
  await chrome.storage.sync.set({ [KEYS.activeTheme]: theme });
}

/**
 * Reads the stored theme, changes it with `fn`, and writes it back. Use this from places that
 * change one part of the theme (like the calendar page saving a color assignment), so they do
 * not overwrite other parts with an old copy.
 */
export async function patchActiveTheme(fn: (theme: Theme) => Theme): Promise<Theme> {
  const next = fn(await getActiveTheme());
  await setActiveTheme(next);
  return next;
}

/** Whether the theme is shown on the calendar (false after "Back to Google default"). */
export async function getEnabled(): Promise<boolean> {
  const r = await chrome.storage.sync.get(KEYS.enabled);
  return r[KEYS.enabled] !== false;
}

export async function setEnabled(enabled: boolean): Promise<void> {
  await chrome.storage.sync.set({ [KEYS.enabled]: enabled });
}

/** Stores a photo under a new `bg:<id>` key and returns the key. */
export async function saveImage(image: StoredImage): Promise<string> {
  const key = IMAGE_PREFIX + crypto.randomUUID();
  await chrome.storage.local.set({ [key]: image });
  return key;
}

export async function loadImage(key: string): Promise<StoredImage | null> {
  const r = await chrome.storage.local.get(key);
  const v = r[key];
  return isStoredImage(v) ? v : null;
}

export async function removeImage(key: string): Promise<void> {
  await chrome.storage.local.remove(key);
}

async function getEventImageIndex(): Promise<Record<string, number>> {
  const r = await chrome.storage.local.get(KEYS.eventImages);
  const v = r[KEYS.eventImages];
  return typeof v === 'object' && v !== null ? (v as Record<string, number>) : {};
}

/** Stores an event picture under a new `img:<id>` key and returns the key. */
export async function saveEventImage(image: StoredEventImage): Promise<string> {
  const key = EVENT_IMAGE_PREFIX + crypto.randomUUID();
  const index = await getEventImageIndex();
  await chrome.storage.local.set({
    [key]: image,
    [KEYS.eventImages]: { ...index, [key]: image.added },
  });
  return key;
}

export async function loadEventImage(key: string): Promise<StoredEventImage | null> {
  const r = await chrome.storage.local.get(key);
  const v = r[key];
  return isStoredEventImage(v) ? v : null;
}

/** Event picture keys, newest first. */
export async function recentEventImages(): Promise<string[]> {
  const index = await getEventImageIndex();
  return Object.entries(index)
    .sort((a, b) => b[1] - a[1])
    .map(([k]) => k);
}

/** Every key in local storage (without reading the values when Chrome allows it). */
async function localKeys(): Promise<string[]> {
  const local = chrome.storage.local as chrome.storage.LocalStorageArea & {
    getKeys?: () => Promise<string[]>;
  };
  if (typeof local.getKeys === 'function') return local.getKeys();
  return Object.keys(await chrome.storage.local.get(null));
}

/**
 * Deletes photos and event pictures nothing uses: not the active theme, not any saved theme, not
 * `extra` (deleted themes that can still be undone). The newest few unused event pictures stay
 * for the "recent" row.
 */
export async function cleanupImages(extra: Theme[] = []): Promise<void> {
  const [active, lib, index, keys] = await Promise.all([
    getActiveTheme(),
    loadLibrary(),
    getEventImageIndex(),
    localKeys(),
  ]);
  const themes = [active, ...Object.values(lib.themes).map((s) => s.theme), ...extra];
  const gone = imagesToDelete(
    keys.filter((k) => k.startsWith(IMAGE_PREFIX)),
    index,
    themes,
    RECENT_EVENT_IMAGES,
  );
  if (gone.length === 0) return;
  await chrome.storage.local.remove(gone);
  const next = { ...index };
  for (const k of gone) delete next[k];
  await chrome.storage.local.set({ [KEYS.eventImages]: next });
}

// ---- My themes ---------------------------------------------------------------------------

type ThemeIndex = { order: string[]; activeId: string | null };

const isIndex = (v: unknown): v is ThemeIndex =>
  typeof v === 'object' &&
  v !== null &&
  Array.isArray((v as ThemeIndex).order) &&
  (v as ThemeIndex).order.every((x) => typeof x === 'string');

function parseSaved(id: string, v: unknown): SavedTheme | null {
  if (typeof v !== 'object' || v === null) return null;
  const o = v as Record<string, unknown>;
  const theme = normalizeTheme(o.theme);
  const name = typeof o.name === 'string' && o.name.trim() ? o.name.slice(0, 60) : theme.name;
  const num = (x: unknown, d: number) => (typeof x === 'number' && Number.isFinite(x) ? x : d);
  return {
    id,
    name,
    theme: { ...theme, name },
    thumb: typeof o.thumb === 'string' && o.thumb.startsWith('data:image/') ? o.thumb : '',
    created: num(o.created, 0),
    updated: num(o.updated, num(o.created, 0)),
  };
}

/**
 * Reads My themes. The first time (no index yet), the theme saved before My themes existed
 * becomes "My first theme".
 */
export async function loadLibrary(): Promise<Library> {
  const r = await chrome.storage.local.get(KEYS.themeIndex);
  const index = r[KEYS.themeIndex];
  if (!isIndex(index)) {
    const sync = await chrome.storage.sync.get(KEYS.activeTheme);
    const lib = migrateLegacy(sync[KEYS.activeTheme], Date.now());
    await writeLibrary(null, lib);
    return lib;
  }
  const keys = index.order.map((id) => THEME_PREFIX + id);
  const got = keys.length ? await chrome.storage.local.get(keys) : {};
  const themes: Record<string, SavedTheme> = {};
  const order: string[] = [];
  for (const id of index.order) {
    const saved = parseSaved(id, got[THEME_PREFIX + id]);
    if (saved && !themes[id]) {
      themes[id] = saved;
      order.push(id);
    }
  }
  const activeId = index.activeId && themes[index.activeId] ? index.activeId : null;
  return { order, activeId, themes };
}

/** Writes what changed between `prev` (null: nothing written yet) and `next`. */
export async function writeLibrary(prev: Library | null, next: Library): Promise<void> {
  const set: Record<string, unknown> = {};
  for (const id of next.order) {
    if (prev?.themes[id] !== next.themes[id]) set[THEME_PREFIX + id] = next.themes[id];
  }
  set[KEYS.themeIndex] = { order: next.order, activeId: next.activeId } satisfies ThemeIndex;
  await chrome.storage.local.set(set);
  const gone = (prev?.order ?? []).filter((id) => !next.themes[id]).map((id) => THEME_PREFIX + id);
  if (gone.length) await chrome.storage.local.remove(gone);
}

/** Reads the library, changes it with `fn`, and writes back what changed. */
export async function patchLibrary(fn: (lib: Library) => Library): Promise<Library> {
  const prev = await loadLibrary();
  const next = fn(prev);
  if (next !== prev) await writeLibrary(prev, next);
  return next;
}

/** Applies a saved theme: it becomes the active theme, and the theme is switched on. */
export async function applySavedTheme(id: string): Promise<Theme | null> {
  const prev = await loadLibrary();
  const done = applySaved(prev, id);
  if (!done) return null;
  await setActiveTheme(done.theme);
  await writeLibrary(prev, done.lib);
  await setEnabled(true);
  return done.theme;
}

/** Pictures a theme points at that are no longer stored (for example after storage was cleared). */
export async function missingImages(
  theme: Theme,
): Promise<{ photo: boolean; calendars: string[] }> {
  const photoKey = theme.background?.imageKey;
  const cal = Object.entries(theme.calendarImages);
  const keys = [...(photoKey ? [photoKey] : []), ...cal.map(([, c]) => c.imageKey)];
  if (keys.length === 0) return { photo: false, calendars: [] };
  const present = new Set(Object.keys(await chrome.storage.local.get(keys)));
  return {
    photo: Boolean(photoKey) && !present.has(photoKey!),
    calendars: cal.filter(([, c]) => !present.has(c.imageKey)).map(([k]) => k),
  };
}

/** A calendar's name and its Google color, as listed in Google's sidebar. */
export type CalendarName = { name: string; key: string };

export async function getCalendarNames(): Promise<CalendarName[]> {
  const r = await chrome.storage.local.get(KEYS.calendarNames);
  const v = r[KEYS.calendarNames];
  return Array.isArray(v)
    ? v.filter(
        (x): x is CalendarName =>
          typeof x?.name === 'string' && typeof x?.key === 'string' && x.key.startsWith('#'),
      )
    : [];
}

export async function setCalendarNames(names: CalendarName[]): Promise<void> {
  await chrome.storage.local.set({ [KEYS.calendarNames]: names });
}

/** What auto readability picked on the open calendar, and for which settings. */
export type AutoReadout = {
  imageKey: string;
  placement: Placement;
  focus: [number, number];
  /** Backing colors per region, since auto opacity depends on them. */
  colors: Record<Region, string>;
  blur: number;
  /** Auto backing opacity per region. */
  opacity: Record<Region, number>;
  scheme: Scheme;
  /** Busyness per region (0 flat, 1 very busy). */
  busy: Record<Region, number>;
  /** The photo's darkest and lightest parts per region (sRGB grey, after blur). */
  range: Record<Region, PhotoRange>;
  /** Frosted label pill opacity, and whether pills are drawn. */
  pill: number;
  backdropsOn: boolean;
  /** Veil color per region as drawn (Auto resolved to its palette tone). */
  veil: Record<Region, string>;
  /** Opacity per region as drawn (manual or auto). */
  shown: Record<Region, number>;
  /** The label color the veil was planned against. */
  text: string;
  /** What it was planned for (label color setting, label backdrops, hue): see backingPlanKey. */
  plan: string;
};

export async function getAutoReadout(): Promise<AutoReadout | null> {
  const r = await chrome.storage.local.get(KEYS.bgAuto);
  const v = r[KEYS.bgAuto] as AutoReadout | undefined;
  return v &&
    typeof v.imageKey === 'string' &&
    typeof v.opacity === 'object' &&
    v.opacity &&
    typeof v.range === 'object' &&
    v.range
    ? v
    : null;
}

export async function setAutoReadout(readout: AutoReadout): Promise<void> {
  await chrome.storage.local.set({ [KEYS.bgAuto]: readout });
}

/** What text sits on in the open calendar (for the Text and accents badges). */
export type TextReadout = {
  scheme: Scheme;
  /** The darkest and lightest colors behind labels, as hex. */
  backdrop: { lo: string; hi: string };
  /** Event fills in use (as drawn), for Event titles badges. */
  fills: string[];
};

export async function getTextReadout(): Promise<TextReadout | null> {
  const v = (await chrome.storage.local.get(KEYS.textAuto))[KEYS.textAuto] as
    TextReadout | undefined;
  return v && typeof v.backdrop?.lo === 'string' && Array.isArray(v.fills) ? v : null;
}

export async function setTextReadout(r: TextReadout): Promise<void> {
  await chrome.storage.local.set({ [KEYS.textAuto]: r });
}

/** Asks an open calendar tab to check readability (any tab that sees it answers). */
export async function requestCheck(): Promise<number> {
  const id = Date.now();
  await chrome.storage.local.set({ [KEYS.checkRequest]: { id } });
  return id;
}

export async function getCheckRequest(): Promise<number | null> {
  const v = (await chrome.storage.local.get(KEYS.checkRequest))[KEYS.checkRequest] as
    { id?: unknown } | undefined;
  return typeof v?.id === 'number' ? v.id : null;
}

export async function getCheckResult(): Promise<CheckResult | null> {
  const v = (await chrome.storage.local.get(KEYS.checkResult))[KEYS.checkResult] as
    CheckResult | undefined;
  return v && typeof v.id === 'number' && Array.isArray(v.failing) ? v : null;
}

export async function setCheckResult(r: CheckResult): Promise<void> {
  await chrome.storage.local.set({ [KEYS.checkResult]: r });
}

export type StorageChangeKind = {
  theme: boolean;
  enabled: boolean;
  image: boolean;
  auto: boolean;
  names: boolean;
  /** My themes changed (a theme saved, renamed, deleted, or another one applied). */
  library: boolean;
  /** The open tab reported what text sits on. */
  text: boolean;
  /** A readability check was asked for. */
  checkRequest: boolean;
  /** A readability check finished. */
  checkResult: boolean;
};

/** Calls `cb` when the theme, the on/off switch, a stored picture, the auto readout or the calendar names change. Returns an unsubscribe. */
export function onStorageChange(cb: (kind: StorageChangeKind) => void): () => void {
  const listener = (changes: Record<string, chrome.storage.StorageChange>, area: string) => {
    const keys = Object.keys(changes);
    const kind: StorageChangeKind = {
      theme: area === 'sync' && keys.includes(KEYS.activeTheme),
      enabled: area === 'sync' && keys.includes(KEYS.enabled),
      image:
        area === 'local' &&
        keys.some((k) => k.startsWith(IMAGE_PREFIX) || k.startsWith(EVENT_IMAGE_PREFIX)),
      auto: area === 'local' && keys.includes(KEYS.bgAuto),
      names: area === 'local' && keys.includes(KEYS.calendarNames),
      library:
        area === 'local' && keys.some((k) => k === KEYS.themeIndex || k.startsWith(THEME_PREFIX)),
      text: area === 'local' && keys.includes(KEYS.textAuto),
      checkRequest: area === 'local' && keys.includes(KEYS.checkRequest),
      checkResult: area === 'local' && keys.includes(KEYS.checkResult),
    };
    if (Object.values(kind).some(Boolean)) cb(kind);
  };
  chrome.storage.onChanged.addListener(listener);
  return () => chrome.storage.onChanged.removeListener(listener);
}

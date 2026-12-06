/**
 * Typed wrappers around chrome.storage.
 * - `activeTheme` (sync): the current Theme, without the photo.
 * - `enabled` (sync): false after "Back to Google default"; the theme is kept for switching back on.
 * - `bg:<id>` (local): the photo itself, shrunk.
 * - `bgAuto` (local): what auto readability picked on the open calendar, for the options page to show.
 */
import { isStoredImage, type StoredImage } from './image';
import type { Scheme } from './surface';
import { normalizeTheme, type Placement, type Region, type Theme } from './theme';

export const KEYS = {
  activeTheme: 'activeTheme',
  enabled: 'enabled',
  myThemes: 'myThemes',
  bgAuto: 'bgAuto',
} as const;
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
};

export async function getAutoReadout(): Promise<AutoReadout | null> {
  const r = await chrome.storage.local.get(KEYS.bgAuto);
  const v = r[KEYS.bgAuto] as AutoReadout | undefined;
  return v && typeof v.imageKey === 'string' && typeof v.opacity === 'object' && v.opacity
    ? v
    : null;
}

export async function setAutoReadout(readout: AutoReadout): Promise<void> {
  await chrome.storage.local.set({ [KEYS.bgAuto]: readout });
}

export type StorageChangeKind = { theme: boolean; enabled: boolean; image: boolean; auto: boolean };

/** Calls `cb` when the theme, the on/off switch, a stored photo, or the auto readout changes. Returns an unsubscribe. */
export function onStorageChange(cb: (kind: StorageChangeKind) => void): () => void {
  const listener = (changes: Record<string, chrome.storage.StorageChange>, area: string) => {
    const keys = Object.keys(changes);
    const kind: StorageChangeKind = {
      theme: area === 'sync' && keys.includes(KEYS.activeTheme),
      enabled: area === 'sync' && keys.includes(KEYS.enabled),
      image: area === 'local' && keys.some((k) => k.startsWith(IMAGE_PREFIX)),
      auto: area === 'local' && keys.includes(KEYS.bgAuto),
    };
    if (kind.theme || kind.enabled || kind.image || kind.auto) cb(kind);
  };
  chrome.storage.onChanged.addListener(listener);
  return () => chrome.storage.onChanged.removeListener(listener);
}

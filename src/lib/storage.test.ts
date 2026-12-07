import { beforeEach, describe, expect, it } from 'vitest';
import { FIRST_THEME_ID, FIRST_THEME_NAME, saveAsNew, remove } from './library';
import {
  applySavedTheme,
  cleanupImages,
  getActiveTheme,
  getEnabled,
  loadLibrary,
  missingImages,
  writeLibrary,
} from './storage';
import { DEFAULT_BACKGROUND, DEFAULT_THEME, type Theme } from './theme';

/** In-memory chrome.storage (sync and local). */
function fakeChrome() {
  const area = () => {
    const data: Record<string, unknown> = {};
    return {
      data,
      async get(k: string | string[] | null) {
        if (k === null) return structuredClone(data);
        const ks = Array.isArray(k) ? k : [k];
        return Object.fromEntries(
          ks.filter((x) => x in data).map((x) => [x, structuredClone(data[x])]),
        );
      },
      async set(o: Record<string, unknown>) {
        for (const [k, v] of Object.entries(o)) data[k] = structuredClone(v);
      },
      async remove(k: string | string[]) {
        for (const x of Array.isArray(k) ? k : [k]) delete data[x];
      },
    };
  };
  const sync = area();
  const local = area();
  (globalThis as unknown as { chrome: unknown }).chrome = {
    storage: { sync, local, onChanged: { addListener() {}, removeListener() {} } },
  };
  return { sync: sync.data, local: local.data };
}

const photo = { dataUrl: 'data:image/jpeg;base64,AA', width: 10, height: 10 };
const withPhoto = (key: string, patch: Partial<Theme> = {}): Theme => ({
  ...structuredClone(DEFAULT_THEME),
  palette: ['#2f5d50', '#a7c4a0', '#e9e4d8', '#c8553d', '#1b1f1d'],
  background: { ...structuredClone(DEFAULT_BACKGROUND), imageKey: key },
  ...patch,
});

let store: ReturnType<typeof fakeChrome>;
beforeEach(() => {
  store = fakeChrome();
});

describe('My themes in storage', () => {
  it('old single-theme data becomes "My first theme" on first read, once', async () => {
    store.sync.activeTheme = withPhoto('bg:old');
    const lib = await loadLibrary();
    expect(lib.order).toEqual([FIRST_THEME_ID]);
    expect(lib.themes[FIRST_THEME_ID].name).toBe(FIRST_THEME_NAME);
    expect(store.local.themeIndex).toEqual({ order: [FIRST_THEME_ID], activeId: FIRST_THEME_ID });
    expect(store.local[`theme:${FIRST_THEME_ID}`]).toBeTruthy();
    // Reading again does not migrate again.
    expect((await loadLibrary()).order).toEqual([FIRST_THEME_ID]);
  });

  it('each theme under its own key; deleting removes the key', async () => {
    let lib = saveAsNew(await loadLibrary(), withPhoto('bg:a'), {
      id: 'a',
      name: 'A',
      thumb: '',
      now: 1,
    });
    await writeLibrary(null, lib);
    expect(Object.keys(store.local).filter((k) => k.startsWith('theme:'))).toEqual(['theme:a']);
    const prev = lib;
    lib = remove(lib, 'a').lib;
    await writeLibrary(prev, lib);
    expect(store.local['theme:a']).toBeUndefined();
    expect(store.local.themeIndex).toEqual({ order: [], activeId: null });
  });

  it('applying a saved theme makes it the active theme and switches the theme on', async () => {
    store.sync.enabled = false;
    const lib = saveAsNew(await loadLibrary(), withPhoto('bg:a', { eventStyle: 'outline' }), {
      id: 'a',
      name: 'A',
      thumb: '',
      now: 1,
    });
    await writeLibrary(null, { ...lib, activeId: null });
    await applySavedTheme('a');
    expect((await getActiveTheme()).eventStyle).toBe('outline');
    expect((await loadLibrary()).activeId).toBe('a');
    expect(await getEnabled()).toBe(true);
  });

  it('cleanup keeps every photo a saved theme or the active theme uses', async () => {
    store.local['bg:saved'] = photo;
    store.local['bg:active'] = photo;
    store.local['bg:undo'] = photo;
    store.local['bg:orphan'] = photo;
    store.local['img:saved'] = photo;
    store.local['img:orphan'] = photo;
    store.local.eventImages = { 'img:saved': 1, 'img:orphan': 2 };
    store.sync.activeTheme = withPhoto('bg:active');
    const lib = saveAsNew(
      await loadLibrary(),
      withPhoto('bg:saved', {
        calendarImages: {
          '#039be5': {
            imageKey: 'img:saved',
            focus: [0.5, 0.5],
            overlay: 0.4,
            overlayAuto: true,
            text: 'auto',
          },
        },
      }),
      { id: 's', name: 'S', thumb: '', now: 1 },
    );
    await writeLibrary(await loadLibrary(), lib);

    // img:orphan stays: unused, but one of the newest six (the "recent" row).
    await cleanupImages([withPhoto('bg:undo')]);
    for (const k of ['bg:saved', 'bg:active', 'bg:undo', 'img:saved', 'img:orphan'])
      expect(store.local[k], k).toBeTruthy();
    expect(store.local['bg:orphan']).toBeUndefined();
  });

  it('missing pictures are reported, not fatal', async () => {
    store.local['bg:here'] = photo;
    const t = withPhoto('bg:gone', {
      calendarImages: {
        '#039be5': {
          imageKey: 'img:gone',
          focus: [0.5, 0.5],
          overlay: 0.4,
          overlayAuto: true,
          text: 'auto',
        },
      },
    });
    expect(await missingImages(t)).toEqual({ photo: true, calendars: ['#039be5'] });
    expect(await missingImages(withPhoto('bg:here'))).toEqual({ photo: false, calendars: [] });
  });
});

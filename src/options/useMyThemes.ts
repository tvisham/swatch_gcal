/** State and actions behind the "My themes" card: the saved list, save / apply / rename / duplicate / delete with undo, and presets. */
import { useEffect, useRef, useState } from 'react';
import {
  addTheme,
  applySaved,
  duplicate,
  EMPTY_LIBRARY,
  hasUnsavedChanges,
  LibraryError,
  overwrite,
  remove,
  rename,
  restore,
  saveAsNew,
  type Library,
  type Removed,
} from '../lib/library';
import { PRESETS, themeFromPreset, type Preset } from '../lib/presets';
import {
  cleanupImages,
  loadImage,
  loadLibrary,
  onStorageChange,
  setActiveTheme,
  setEnabled,
  writeLibrary,
} from '../lib/storage';
import type { Theme } from '../lib/theme';
import { makeThumbnail } from './thumbnail';

export const UNDO_MS = 10_000;

/** Deleted themes that can still be undone: their pictures must survive cleanup. */
let undoable: Theme[] = [];
export const pendingUndoThemes = () => undoable;

const errorText = (e: unknown) => (e instanceof Error ? e.message : String(e));

type Options = {
  theme: Theme | null;
  /** The active theme's photo (data URL), for its thumbnail. */
  photoUrl: string | null;
  /** A different theme was applied (here or from the popup): show it. */
  onApplied: (theme: Theme) => void;
  /** Saves the active theme now (flushing pending edits). */
  saveNow: (theme: Theme) => Promise<void>;
  onError: (message: string) => void;
};

export function useMyThemes({ theme, photoUrl, onApplied, saveNow, onError }: Options) {
  const [lib, setLib] = useState<Library>(EMPTY_LIBRARY);
  const [busy, setBusy] = useState(false);
  const [undo, setUndo] = useState<Removed | null>(null);
  const [presetThumbs, setPresetThumbs] = useState<Record<string, string>>({});
  /** The library as this page last wrote or read it, to tell our own writes from others'. */
  const libRef = useRef<Library>(EMPTY_LIBRARY);
  const undoTimer = useRef(0);

  const commit = async (next: Library) => {
    const prev = libRef.current;
    libRef.current = next;
    setLib(next);
    await writeLibrary(prev, next);
  };

  // Load the list (migrating old data the first time), and follow changes from the popup.
  useEffect(() => {
    let cancelled = false;
    loadLibrary().then(
      (l) => {
        if (cancelled) return;
        libRef.current = l;
        setLib(l);
      },
      (e) => onError(`Could not load My themes: ${errorText(e)}`),
    );
    const off = onStorageChange((kind) => {
      if (!kind.library) return;
      loadLibrary().then(
        (l) => {
          const appliedElsewhere = l.activeId !== libRef.current.activeId && l.activeId !== null;
          libRef.current = l;
          setLib(l);
          if (appliedElsewhere) {
            const t = l.themes[l.activeId!]?.theme;
            if (t) onApplied(structuredClone(t));
          }
        },
        () => {},
      );
    });
    return () => {
      cancelled = true;
      off();
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps -- run once; handlers read refs
  }, []);

  // Preset previews, drawn once.
  useEffect(() => {
    let cancelled = false;
    Promise.all(PRESETS.map(async (p) => [p.id, await makeThumbnail(p.theme, null)] as const)).then(
      (all) => {
        if (!cancelled) setPresetThumbs(Object.fromEntries(all));
      },
      () => {},
    );
    return () => {
      cancelled = true;
    };
  }, []);

  // Themes without a preview (the one migrated from old data) get one.
  useEffect(() => {
    const missing = lib.order.filter((id) => !lib.themes[id].thumb);
    if (missing.length === 0) return;
    let cancelled = false;
    (async () => {
      let next = libRef.current;
      for (const id of missing) {
        const saved = next.themes[id];
        if (!saved) continue;
        const key = saved.theme.background?.imageKey;
        const img = key ? await loadImage(key) : null;
        const thumb = await makeThumbnail(saved.theme, img?.dataUrl ?? null);
        if (!thumb) continue;
        next = { ...next, themes: { ...next.themes, [id]: { ...saved, thumb } } };
      }
      if (!cancelled && next !== libRef.current) await commit(next);
    })().catch(() => {});
    return () => {
      cancelled = true;
    };
  }, [lib]);

  const run = async (what: string, fn: () => Promise<void>) => {
    setBusy(true);
    try {
      await fn();
    } catch (e) {
      onError(e instanceof LibraryError ? e.message : `Could not ${what}: ${errorText(e)}`);
    } finally {
      setBusy(false);
    }
  };

  const thumbOf = (t: Theme) => makeThumbnail(t, t.background?.imageKey ? photoUrl : null);
  const dirty = theme ? hasUnsavedChanges(lib, theme) : false;
  const activeName = lib.activeId ? lib.themes[lib.activeId]?.name : undefined;

  /** Asks before throwing away unsaved changes. */
  const okToLeave = () =>
    !dirty || window.confirm(`Discard the unsaved changes to "${activeName}"?`);

  const clearUndo = () => {
    clearTimeout(undoTimer.current);
    undoable = [];
    setUndo(null);
  };

  return {
    lib,
    dirty,
    busy,
    presetThumbs,
    presets: PRESETS,
    undo: undo ? { name: undo.saved.name } : null,
    suggestedName: activeName ? `${activeName} 2` : theme?.name || 'My theme',

    save: () =>
      run('save', async () => {
        if (!theme || !lib.activeId) return;
        await saveNow(theme);
        await commit(
          overwrite(libRef.current, lib.activeId, theme, await thumbOf(theme), Date.now()),
        );
      }),

    saveAsNew: (name: string) =>
      run('save', async () => {
        if (!theme) return;
        const next = saveAsNew(libRef.current, theme, {
          id: crypto.randomUUID(),
          name,
          thumb: await thumbOf(theme),
          now: Date.now(),
        });
        await commit(next);
        await saveNow({ ...theme, name: next.themes[next.activeId!].name });
      }),

    apply: (id: string) =>
      run('apply the theme', async () => {
        if (!okToLeave()) return;
        const done = applySaved(libRef.current, id);
        if (!done) return;
        await setActiveTheme(done.theme);
        await commit(done.lib);
        await setEnabled(true);
        onApplied(done.theme);
      }),

    rename: (id: string, name: string) =>
      run('rename', async () => {
        const next = rename(libRef.current, id, name, Date.now());
        await commit(next);
        if (next.activeId === id && theme) await saveNow({ ...theme, name: next.themes[id].name });
      }),

    duplicate: (id: string) =>
      run('duplicate', async () => {
        await commit(duplicate(libRef.current, id, crypto.randomUUID(), Date.now()));
      }),

    remove: (id: string) =>
      run('delete', async () => {
        const { lib: next, removed } = remove(libRef.current, id);
        if (!removed) return;
        clearTimeout(undoTimer.current);
        undoable = [removed.saved.theme];
        setUndo(removed);
        await commit(next);
        // After the undo window, pictures only the deleted theme used can go.
        undoTimer.current = window.setTimeout(() => {
          clearUndo();
          cleanupImages().catch(() => {});
        }, UNDO_MS);
      }),

    undoRemove: () =>
      run('undo', async () => {
        if (!undo) return;
        const next = restore(libRef.current, undo);
        clearUndo();
        await commit(next);
      }),

    applyPreset: (p: Preset) =>
      run('apply the preset', async () => {
        if (!theme || !okToLeave()) return;
        const t = themeFromPreset(p, theme);
        await saveNow(t);
        await commit({ ...libRef.current, activeId: null });
        await setEnabled(true);
        onApplied(t);
      }),

    duplicatePreset: (p: Preset) =>
      run('duplicate the preset', async () => {
        await commit(
          addTheme(
            libRef.current,
            p.theme,
            {
              id: crypto.randomUUID(),
              name: p.name,
              thumb: presetThumbs[p.id] ?? '',
              now: Date.now(),
            },
            false,
          ),
        );
      }),
  };
}

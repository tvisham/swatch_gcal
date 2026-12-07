/** The theme editor page: My themes, background photo (place it, tune readability), colors picked from a picture, and how they land on the calendar. */
import { useEffect, useRef, useState, type DragEvent } from 'react';
import { backingChecks, PHOTO_REGIONS, shownBacking } from '../lib/backing';
import { hexToRgb, type RGB } from '../lib/color';
import { backdropFromHex, fixAll } from '../lib/fixAll';
import type { CheckResult } from '../lib/readabilityScan';
import { shuffleColors } from '../lib/assign';
import type { Focus } from '../lib/cover';
import {
  EVENT_IMAGE_WIDTH,
  imageGrid,
  lumPercentiles,
  newCalendarImage,
  type StoredEventImage,
} from '../lib/eventImage';
import { extractColors } from '../lib/extract';
import {
  EXTRACT_SIDE,
  lumGridFromDataUrl,
  pixelsFromImage,
  shrinkImageFile,
  type StoredImage,
} from '../lib/image';
import type { LumGrid } from '../lib/readability';
import { fromPicture, rebuildPalette } from '../lib/palette';
import { effectiveRoles, type RoleKind } from '../lib/roles';
import {
  cleanupImages,
  getActiveTheme,
  getAutoReadout,
  getCalendarNames,
  getEnabled,
  loadImage,
  onStorageChange,
  recentEventImages,
  saveEventImage,
  saveImage,
  setActiveTheme,
  setEnabled,
  getTextReadout,
  getCheckResult,
  requestCheck,
  type AutoReadout,
  type CalendarName,
  type TextReadout,
} from '../lib/storage';
import type { Scheme } from '../lib/surface';
import {
  DEFAULT_BACKGROUND,
  REGIONS,
  type Background,
  type CalendarImage,
  type Placement,
  type Region,
  type Theme,
} from '../lib/theme';
import { BackingCard } from './BackingCard';
import { CalendarColorsCard } from './CalendarColorsCard';
import { FocusPicker } from './FocusPicker';
import { MyThemesCard } from './MyThemesCard';
import { pendingUndoThemes, useMyThemes } from './useMyThemes';
import { PaletteCard, type Extraction } from './PaletteCard';
import { Preview } from './Preview';
import {
  estimateBacking,
  estimateTextBackdrop,
  previewPage,
  type BackingView,
} from './previewLayout';
import { TextCard } from './TextCard';
import { backingPlanKey, darkEventFill } from '../lib/textColors';

const SAVE_DELAY_MS = 300;
/** Event pictures can be tall (portrait); they are shrunk to 600 px wide and at most this tall. */
const EVENT_IMAGE_MAX_HEIGHT = 2400;

const PLACEMENT_OPTIONS: { value: Placement; label: string; hint: string }[] = [
  {
    value: 'grid',
    label: 'Calendar area',
    hint: 'Headers, time labels and grid. Top bar and sidebar stay solid',
  },
  { value: 'page', label: 'Whole page', hint: 'Everywhere, including the top bar and sidebar' },
  { value: 'peek', label: 'Peek', hint: 'Only in the empty time slots' },
  { value: 'frame', label: 'Frame', hint: 'Everywhere except the time slots, which stay solid' },
];

type Photo = { key: string; image: StoredImage; lum: LumGrid };

async function loadPhoto(key: string): Promise<Photo | null> {
  const image = await loadImage(key);
  return image ? { key, image, lum: await lumGridFromDataUrl(image.dataUrl) } : null;
}

const sameFocus = (a: Focus, b: Focus) =>
  Math.abs(a[0] - b[0]) < 1e-6 && Math.abs(a[1] - b[1]) < 1e-6;

const errorText = (e: unknown) => (e instanceof Error ? e.message : String(e));

export function Options() {
  const [theme, setTheme] = useState<Theme | null>(null);
  const [photo, setPhoto] = useState<Photo | null>(null);
  const [readout, setReadout] = useState<AutoReadout | null>(null);
  const [scheme, setScheme] = useState<Scheme>('light');
  const [busy, setBusy] = useState(false);
  const [status, setStatus] = useState('');
  const [error, setError] = useState('');
  const [dragging, setDragging] = useState(false);
  const [extraction, setExtraction] = useState<Extraction | null>(null);
  const [extracting, setExtracting] = useState(false);
  const [enabled, setEnabledState] = useState(true);
  const [names, setNames] = useState<CalendarName[]>([]);
  const [recent, setRecent] = useState<string[]>([]);
  const [imageBusy, setImageBusy] = useState<string | null>(null);
  /** The theme points at a photo that is no longer stored (storage cleared, for example). */
  const [photoMissing, setPhotoMissing] = useState(false);
  const [textReadout, setTextReadoutState] = useState<TextReadout | null>(null);
  const [checkResult, setCheckResultState] = useState<CheckResult | null>(null);
  const [checkWaiting, setCheckWaiting] = useState(false);
  const [fixed, setFixed] = useState<string[] | null>(null);
  /** The readability check this page asked for (results of older ones are ignored). */
  const checkId = useRef(0);
  const checkTimer = useRef(0);
  const fileInput = useRef<HTMLInputElement>(null);
  /** Set when the user edits; the save effect only writes edited themes. */
  const dirty = useRef(false);
  const latest = useRef<Theme | null>(null);

  // Load the saved theme and photo once, and follow what auto readability reports.
  useEffect(() => {
    let cancelled = false;
    (async () => {
      const t = await getActiveTheme();
      const p = t.background?.imageKey ? await loadPhoto(t.background.imageKey) : null;
      const r = await getAutoReadout();
      const on = await getEnabled();
      const n = await getCalendarNames();
      const rec = await recentEventImages();
      const tx = await getTextReadout();
      const cr = await getCheckResult();
      if (cancelled) return;
      setTextReadoutState(tx);
      setCheckResultState(cr);
      setPhotoMissing(Boolean(t.background?.imageKey) && !p);
      setNames(n);
      setRecent(rec);
      setTheme(t);
      setEnabledState(on);
      setPhoto(p);
      setReadout(r);
      // Start in the mode the open calendar is in.
      const seenScheme = r?.scheme ?? tx?.scheme;
      if (seenScheme) setScheme(seenScheme);
    })().catch((e) => setError(`Could not load your theme: ${errorText(e)}`));
    const off = onStorageChange((kind) => {
      if (kind.auto) getAutoReadout().then(setReadout, () => {});
      if (kind.text) getTextReadout().then(setTextReadoutState, () => {});
      if (kind.checkResult)
        getCheckResult().then(
          (r) => {
            if (!r || r.id < checkId.current) return;
            clearTimeout(checkTimer.current);
            setCheckResultState(r);
            setCheckWaiting(false);
          },
          () => {},
        );
      if (kind.enabled) getEnabled().then(setEnabledState, () => {});
      if (kind.names) getCalendarNames().then(setNames, () => {});
      if (kind.image) recentEventImages().then(setRecent, () => {});
      // The calendar page saves color assignments (new calendars, drag and drop, Shuffle).
      // Take those in without touching edits made here.
      if (kind.theme) {
        getActiveTheme().then(
          (fresh) =>
            setTheme((t) =>
              t && t.palette.join() === fresh.palette.join()
                ? { ...t, calendarColors: fresh.calendarColors }
                : t,
            ),
          () => {},
        );
      }
    });
    return () => {
      cancelled = true;
      off();
    };
  }, []);

  // Save edits shortly after they stop (sync storage limits how often we can write).
  useEffect(() => {
    latest.current = theme;
    if (!theme || !dirty.current) return;
    const id = setTimeout(() => {
      dirty.current = false;
      setActiveTheme(theme)
        .then(() => {
          setStatus('Saved');
          // Pictures nothing uses any more (never those of a saved theme or the recent row).
          return cleanupImages(pendingUndoThemes());
        })
        .catch((e) => setError(`Could not save: ${errorText(e)}`));
    }, SAVE_DELAY_MS);
    return () => clearTimeout(id);
  }, [theme]);

  // Free the thumbnail of a separate color picture once it is replaced.
  const thumb = extraction?.thumb;
  useEffect(() => {
    return () => {
      if (thumb) URL.revokeObjectURL(thumb);
    };
  }, [thumb]);

  // Don't lose an edit made just before the tab closes.
  useEffect(() => {
    const flush = () => {
      if (dirty.current && latest.current) void setActiveTheme(latest.current);
    };
    window.addEventListener('pagehide', flush);
    return () => window.removeEventListener('pagehide', flush);
  }, []);

  /** An edit to the theme, saved shortly after. */
  const editTheme = (fn: (t: Theme) => Theme) => {
    dirty.current = true;
    setStatus('Saving…');
    setTheme((t) => (t ? fn(t) : t));
  };

  /** Asks the calendar tab in view to check readability. */
  const checkReadability = () => {
    setCheckWaiting(true);
    clearTimeout(checkTimer.current);
    requestCheck().then(
      (id) => {
        checkId.current = id;
        checkTimer.current = window.setTimeout(() => {
          setCheckWaiting(false);
          setError(
            'No Google Calendar tab answered. Open one (or switch to it), then check again.',
          );
        }, CHECK_TIMEOUT_MS);
      },
      (e) => {
        setCheckWaiting(false);
        setError(`Could not check: ${errorText(e)}`);
      },
    );
  };

  const editBackground = (patch: Partial<Background>) => {
    dirty.current = true;
    setStatus('Saving…');
    setTheme((t) => (t?.background ? { ...t, background: { ...t.background, ...patch } } : t));
  };

  const setCalendarImage = (
    key: string,
    fn: (c: CalendarImage | undefined) => CalendarImage | null,
  ) =>
    editTheme((t) => {
      const calendarImages = { ...t.calendarImages };
      const next = fn(calendarImages[key]);
      if (next) calendarImages[key] = next;
      else delete calendarImages[key];
      return { ...t, calendarImages };
    });

  const tintOf = (t: Theme, key: string) => t.calendarColors[key] ?? key;
  const titleOptionsOf = (t: Theme) => ({
    layout: t.eventImageLayout,
    titles: t.text.eventTitles,
    style: t.textStyle,
  });

  /** Shrinks a picture for one calendar's events, stores it, and sets the overlay for 4.5:1. */
  const uploadEventImage = async (key: string, file: File) => {
    if (!theme) return;
    setImageBusy(key);
    setError('');
    try {
      const shrunk = await shrinkImageFile(file, 0.85, EVENT_IMAGE_WIDTH, EVENT_IMAGE_MAX_HEIGHT);
      const lumGrid = await lumGridFromDataUrl(shrunk.dataUrl);
      const stored = {
        ...shrunk,
        lum: lumPercentiles(lumGrid.data),
        grid: imageGrid(lumGrid),
        added: Date.now(),
      };
      const imageKey = await saveEventImage(stored);
      setCalendarImage(key, () =>
        newCalendarImage(imageKey, stored, tintOf(theme, key), titleOptionsOf(theme)),
      );
    } catch (e) {
      setError(errorText(e));
    } finally {
      setImageBusy(null);
    }
  };

  /** Writes a theme now (used for photo changes, which must be saved before the old photo is deleted). */
  const saveNow = async (next: Theme) => {
    dirty.current = false;
    setTheme(next);
    await setActiveTheme(next);
    setStatus('Saved');
  };

  /** Shows a theme applied from My themes (here or from the popup). */
  const showApplied = (t: Theme) => {
    dirty.current = false;
    setTheme(t);
    setStatus('Applied');
    const key = t.background?.imageKey;
    if (!key) {
      setPhoto(null);
      setPhotoMissing(false);
      return;
    }
    loadPhoto(key).then(
      (p) => {
        setPhoto(p);
        setPhotoMissing(!p);
      },
      () => setPhotoMissing(true),
    );
  };

  const myThemes = useMyThemes({
    theme,
    photoUrl: photo && theme?.background?.imageKey === photo.key ? photo.image.dataUrl : null,
    onApplied: showApplied,
    saveNow,
    onError: setError,
  });

  const applyPhotoFile = async (file: File) => {
    if (!theme) return;
    setBusy(true);
    setError('');
    setStatus('Shrinking your photo…');
    try {
      const image = await shrinkImageFile(file);
      const key = await saveImage(image);
      const lum = await lumGridFromDataUrl(image.dataUrl);
      const old = theme.background;
      await saveNow({
        ...theme,
        background: {
          ...DEFAULT_BACKGROUND,
          placement: old?.placement ?? DEFAULT_BACKGROUND.placement,
          imageKey: key,
        },
      });
      setPhoto({ key, image, lum });
      setPhotoMissing(false);
      // The old photo goes only if no saved theme uses it.
      if (old?.imageKey && old.imageKey !== key) await cleanupImages(pendingUndoThemes());
    } catch (e) {
      setStatus('');
      setError(errorText(e));
    } finally {
      setBusy(false);
    }
  };

  const removeBackground = async () => {
    if (!theme) return;
    try {
      await saveNow({ ...theme, background: null });
      setPhoto(null);
      setPhotoMissing(false);
      await cleanupImages(pendingUndoThemes());
    } catch (e) {
      setError(errorText(e));
    }
  };

  /** Picks the main colors of a picture and builds the palette from them. */
  const extractPalette = async (source: string | Blob, label: string) => {
    if (!theme) return;
    setExtracting(true);
    setError('');
    try {
      const t0 = performance.now();
      const { data } = await pixelsFromImage(source, EXTRACT_SIDE);
      const swatches = extractColors(data);
      const ms = Math.round(performance.now() - t0);
      if (swatches.length === 0) throw new Error('No colors found. Is the picture see-through?');
      const hexes = swatches.map((s) => s.hex);
      console.info('[Swatch] colors from', label, 'in', ms, 'ms', hexes);
      // Calendars keep their slot (color #2 stays color #2); roles are picked afresh.
      const extracted = swatches.map((s) => ({
        hex: s.hex,
        share: Math.round(s.share * 100) / 100,
      }));
      await saveNow(fromPicture(theme, extracted));
      setExtraction({
        hexes,
        source: label,
        thumb: typeof source === 'string' ? null : URL.createObjectURL(source),
        ms,
      });
    } catch (e) {
      setError(errorText(e));
    } finally {
      setExtracting(false);
    }
  };

  const onDrop = (e: DragEvent) => {
    e.preventDefault();
    setDragging(false);
    const file = e.dataTransfer.files[0];
    if (file) void applyPhotoFile(file);
  };

  const filePicker = (
    <input
      ref={fileInput}
      type="file"
      accept="image/*"
      hidden
      onChange={(e) => {
        const file = e.target.files?.[0];
        e.target.value = '';
        if (file) void applyPhotoFile(file);
      }}
    />
  );

  if (!theme) {
    return (
      <main className="page">
        <h1>Swatch</h1>
        <p className="muted">{error || 'Loading…'}</p>
      </main>
    );
  }

  const bg = theme.background;
  const hasPhoto = Boolean(bg && photo && bg.imageKey === photo.key);
  const backing = bg && photo && hasPhoto ? backingState(bg, photo, theme, scheme, readout) : null;
  // What text sits on: measured on the open tab when it shows the same mode, else estimated.
  const measuredText = textReadout && textReadout.scheme === scheme ? textReadout : null;
  const textBackdrop =
    backdropFromHex(measuredText?.backdrop) ??
    estimateTextBackdrop(
      theme,
      scheme,
      backing && bg ? { bg, view: backing.view, shownOpacity: backing.shown.opacity } : null,
    );
  const fills =
    measuredText?.fills ??
    [...new Set(Object.values(theme.calendarColors).concat(theme.palette.slice(0, 1)))].map((h) =>
      scheme === 'dark' ? darkEventFill(h) : h,
    );
  const fixEverything = () => {
    const out = fixAll(theme, checkResult, textBackdrop, backing?.checks.hard ?? []);
    const notes = [...out.changes];
    if (out.unthemed)
      notes.push(
        `${out.unthemed} piece${out.unthemed > 1 ? 's' : ''} of text use Google's own color, which Swatch doesn't theme.`,
      );
    setFixed(notes);
    if (out.changes.length) {
      editTheme(() => out.theme);
      // Check again once the calendar has the new colors: before and after.
      window.setTimeout(checkReadability, RECHECK_DELAY_MS);
    }
  };

  return (
    <main className="page">
      <header className="page-head">
        <h1>Swatch</h1>
        <p className="muted">Theme editor</p>
        <span className="status" role="status">
          {status}
        </span>
      </header>
      {error && (
        <p className="error" role="alert">
          {error}
        </p>
      )}
      {filePicker}

      <MyThemesCard
        lib={myThemes.lib}
        dirty={myThemes.dirty}
        suggestedName={myThemes.suggestedName}
        presets={myThemes.presets}
        presetThumbs={myThemes.presetThumbs}
        busy={myThemes.busy}
        undo={myThemes.undo}
        onUndo={() => void myThemes.undoRemove()}
        onApply={(id) => void myThemes.apply(id)}
        onRename={(id, name) => void myThemes.rename(id, name)}
        onDuplicate={(id) => void myThemes.duplicate(id)}
        onDelete={(id) => void myThemes.remove(id)}
        onSave={() => void myThemes.save()}
        onSaveAsNew={(name) => void myThemes.saveAsNew(name)}
        onApplyPreset={(p) => void myThemes.applyPreset(p)}
        onDuplicatePreset={(p) => void myThemes.duplicatePreset(p)}
      />

      {!hasPhoto || !bg || !photo ? (
        <section
          className={`dropzone${dragging ? ' is-dragging' : ''}`}
          onDragOver={(e) => {
            e.preventDefault();
            setDragging(true);
          }}
          onDragLeave={() => setDragging(false)}
          onDrop={onDrop}
        >
          <h2>{photoMissing ? 'Photo missing — upload again' : 'Add a background photo'}</h2>
          <p className="muted">
            It is shrunk and kept on this computer only. Drop it here or choose a file.
          </p>
          <button className="primary" disabled={busy} onClick={() => fileInput.current?.click()}>
            {busy ? 'Working…' : 'Choose a photo'}
          </button>
        </section>
      ) : (
        <Editor
          bg={bg}
          photo={photo}
          palette={theme.palette}
          theme={theme}
          backing={backing!}
          scheme={scheme}
          busy={busy}
          onScheme={setScheme}
          onEdit={editBackground}
          onReplace={() => fileInput.current?.click()}
          onRemove={() => void removeBackground()}
          onDrop={onDrop}
        />
      )}

      <PaletteCard
        palette={theme.palette}
        extracted={theme.extracted}
        extraction={extraction}
        mode={theme.harmony}
        mood={theme.mood}
        locked={theme.locked}
        colorblindCheck={theme.colorblindCheck}
        hasBackground={hasPhoto}
        busy={extracting}
        onUseBackground={() => {
          if (photo) void extractPalette(photo.image.dataUrl, 'your background');
        }}
        onUsePicture={(file) => void extractPalette(file, file.name || 'your picture')}
        onMode={(harmony) => editTheme((t) => rebuildPalette({ ...t, harmony }))}
        onMood={(mood) => editTheme((t) => rebuildPalette({ ...t, mood }))}
        onReshuffle={() => editTheme((t) => rebuildPalette({ ...t, variant: t.variant + 1 }))}
        onToggleLock={(i) =>
          editTheme((t) => ({
            ...t,
            locked: t.locked.includes(i)
              ? t.locked.filter((x) => x !== i)
              : [...t.locked, i].sort((a, b) => a - b),
          }))
        }
        onColorblindCheck={(colorblindCheck) => editTheme((t) => ({ ...t, colorblindCheck }))}
      />

      <TextCard
        theme={theme}
        backdrop={textBackdrop}
        fills={fills}
        measured={Boolean(measuredText)}
        backdropsOn={backing ? backing.view.backdropsOn : null}
        onEdit={editTheme}
        scheme={scheme}
        onScheme={setScheme}
        check={{ result: checkResult, waiting: checkWaiting, fixed }}
        onCheck={() => {
          setFixed(null);
          setError('');
          checkReadability();
        }}
        onFixAll={fixEverything}
      />

      <CalendarColorsCard
        palette={theme.palette}
        roles={effectiveRoles(theme)}
        mapping={theme.calendarColors}
        enabled={enabled}
        onEnabled={(on) => {
          setEnabledState(on);
          setEnabled(on).catch((e) => setError(`Could not switch the theme: ${errorText(e)}`));
        }}
        onRole={(kind: RoleKind, hex) =>
          editTheme((t) => ({ ...t, roles: { ...effectiveRoles(t), [kind]: hex } }))
        }
        onAssign={(key, hex) =>
          editTheme((t) => ({ ...t, calendarColors: { ...t.calendarColors, [key]: hex } }))
        }
        onShuffle={() =>
          editTheme((t) => ({
            ...t,
            calendarColors: shuffleColors(
              Object.keys(t.calendarColors),
              t.palette,
              t.calendarColors,
            ),
          }))
        }
        images={theme.calendarImages}
        names={names}
        recent={recent}
        busyKey={imageBusy}
        onUseColor={(key) => setCalendarImage(key, () => null)}
        onUpload={(key, file) => void uploadEventImage(key, file)}
        onPickImage={(key, imageKey, image: StoredEventImage) =>
          setCalendarImage(key, () =>
            newCalendarImage(imageKey, image, tintOf(theme, key), titleOptionsOf(theme)),
          )
        }
        titleOptions={titleOptionsOf(theme)}
        onImageLayout={(layout) => editTheme((t) => ({ ...t, eventImageLayout: layout }))}
        onImageChange={(key, patch) =>
          setCalendarImage(key, (c) => (c ? { ...c, ...patch } : null))
        }
      />
    </main>
  );
}

const CHECK_TIMEOUT_MS = 10_000;
const RECHECK_DELAY_MS = 1500;

type BackingState = {
  /** Auto readability: measured on the open tab if it matches these settings, else estimated. */
  view: BackingView;
  measured: boolean;
  shown: { blur: number; opacity: Record<Region, number> };
  /** Text contrast per region, and manual veils that leave it under 4.5:1. */
  checks: { contrast: Record<Region, number>; hard: Region[] };
};

function backingState(
  bg: Background,
  photo: Photo,
  theme: Theme,
  scheme: Scheme,
  readout: AutoReadout | null,
): BackingState {
  const measured =
    readout &&
    readout.imageKey === photo.key &&
    readout.placement === bg.placement &&
    readout.scheme === scheme &&
    sameFocus(readout.focus, bg.focus) &&
    REGIONS.every((r) => readout.colors?.[r] === bg.backing[r].color) &&
    readout.plan === backingPlanKey(theme)
      ? readout
      : null;
  const view = measured ?? estimateBacking(bg, photo.image, photo.lum, scheme, theme);
  const shown = shownBacking(bg, view);
  const white = { r: 255, g: 255, b: 255 };
  const veil = Object.fromEntries(
    REGIONS.map((r) => [r, hexToRgb(view.veil[r]) ?? white]),
  ) as Record<Region, RGB>;
  const checks = backingChecks(bg, view, shown.opacity, veil, hexToRgb(view.text) ?? white);
  return { view, measured: Boolean(measured), shown, checks };
}

type EditorProps = {
  bg: Background;
  photo: Photo;
  palette: string[];
  theme: Theme;
  backing: BackingState;
  scheme: Scheme;
  busy: boolean;
  onScheme: (s: Scheme) => void;
  onEdit: (patch: Partial<Background>) => void;
  onReplace: () => void;
  onRemove: () => void;
  onDrop: (e: DragEvent) => void;
};

function Editor({
  bg,
  photo,
  palette,
  theme,
  backing,
  scheme,
  busy,
  onScheme,
  onEdit,
  onReplace,
  onRemove,
  onDrop,
}: EditorProps) {
  const { view: auto, measured, shown, checks } = backing;
  // The region being edited when regions are edited one by one; it must have photo to back.
  const [picked, setRegion] = useState<Region>('grid');
  const visible = PHOTO_REGIONS[bg.placement];
  const region = visible.includes(picked) ? picked : (visible[0] ?? 'grid');

  return (
    <div className="editor" onDragOver={(e) => e.preventDefault()} onDrop={onDrop}>
      <section className="card preview-card">
        <div className="card-head">
          <h2>Preview</h2>
          <div className="segmented" role="group" aria-label="Preview as">
            {(['light', 'dark'] as const).map((s) => (
              <button key={s} aria-pressed={scheme === s} onClick={() => onScheme(s)}>
                {s === 'light' ? 'Light' : 'Dark'}
              </button>
            ))}
          </div>
        </div>
        <Preview
          bg={bg}
          image={photo.image}
          shown={shown}
          veil={auto.veil}
          page={previewPage(theme, scheme, bg, auto, shown.opacity)}
          scheme={scheme}
          highlight={bg.backingSame ? null : region}
        />
        <p className="muted small">
          A made-up week to judge the look. Open Google Calendar to see the real thing; it updates
          live.
        </p>
      </section>

      <div className="side">
        <section className="card">
          <h2>Photo</h2>
          <p className="muted small">Drag the dot onto the part that should stay in view.</p>
          <FocusPicker
            src={photo.image.dataUrl}
            focus={bg.focus}
            onChange={(focus) => onEdit({ focus })}
          />
          <div className="row">
            <button disabled={busy} onClick={onReplace}>
              {busy ? 'Working…' : 'Replace photo'}
            </button>
            <button className="danger" disabled={busy} onClick={onRemove}>
              Remove background
            </button>
          </div>
        </section>

        <section className="card">
          <h2>Placement</h2>
          <div className="choices" role="radiogroup" aria-label="Placement">
            {PLACEMENT_OPTIONS.map((o) => (
              <label key={o.value} className={bg.placement === o.value ? 'is-selected' : undefined}>
                <input
                  type="radio"
                  name="placement"
                  checked={bg.placement === o.value}
                  onChange={() => onEdit({ placement: o.value })}
                />
                <span>
                  {o.label}
                  <small className="muted">{o.hint}</small>
                </span>
              </label>
            ))}
          </div>
        </section>

        <BackingCard
          bg={bg}
          palette={palette}
          shown={shown}
          measured={measured}
          checks={checks}
          onFix={(r) => {
            const next = { ...bg.backing };
            const targets = bg.backingSame ? REGIONS : [r];
            for (const k of targets) next[k] = { ...next[k], auto: true, color: 'auto' };
            onEdit({ backing: next });
          }}
          region={region}
          onRegion={setRegion}
          onEdit={onEdit}
        />
      </div>
    </div>
  );
}

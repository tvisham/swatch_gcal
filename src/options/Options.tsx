/** The theme editor page: background photo (place it, tune readability), colors picked from a picture, and how they land on the calendar. */
import { useEffect, useRef, useState, type DragEvent } from 'react';
import { remapToPalette, shuffleColors } from '../lib/assign';
import type { Focus } from '../lib/cover';
import { extractColors } from '../lib/extract';
import {
  EXTRACT_SIDE,
  lumGridFromDataUrl,
  pixelsFromImage,
  shrinkImageFile,
  type StoredImage,
} from '../lib/image';
import type { LumGrid, Readability } from '../lib/readability';
import { deriveRoles, effectiveRoles, type RoleKind } from '../lib/roles';
import {
  getActiveTheme,
  getAutoReadout,
  getEnabled,
  loadImage,
  onStorageChange,
  removeImage,
  saveImage,
  setActiveTheme,
  setEnabled,
  type AutoReadout,
} from '../lib/storage';
import type { Scheme } from '../lib/surface';
import {
  DEFAULT_BACKGROUND,
  LIMITS,
  type Background,
  type Placement,
  type Theme,
} from '../lib/theme';
import { CalendarColorsCard } from './CalendarColorsCard';
import { FocusPicker } from './FocusPicker';
import { PaletteCard, type Extraction } from './PaletteCard';
import { Preview } from './Preview';
import { estimateReadability } from './previewLayout';

const SAVE_DELAY_MS = 300;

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
      if (cancelled) return;
      setTheme(t);
      setEnabledState(on);
      setPhoto(p);
      setReadout(r);
      if (r) setScheme(r.scheme);
    })().catch((e) => setError(`Could not load your theme: ${errorText(e)}`));
    const off = onStorageChange((kind) => {
      if (kind.auto) getAutoReadout().then(setReadout, () => {});
      if (kind.enabled) getEnabled().then(setEnabledState, () => {});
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
      setActiveTheme(theme).then(
        () => setStatus('Saved'),
        (e) => setError(`Could not save: ${errorText(e)}`),
      );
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

  const editBackground = (patch: Partial<Background>) => {
    dirty.current = true;
    setStatus('Saving…');
    setTheme((t) => (t?.background ? { ...t, background: { ...t.background, ...patch } } : t));
  };

  /** Writes a theme now (used for photo changes, which must be saved before the old photo is deleted). */
  const saveNow = async (next: Theme) => {
    dirty.current = false;
    setTheme(next);
    await setActiveTheme(next);
    setStatus('Saved');
  };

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
      if (old?.imageKey && old.imageKey !== key) await removeImage(old.imageKey);
    } catch (e) {
      setStatus('');
      setError(errorText(e));
    } finally {
      setBusy(false);
    }
  };

  const removeBackground = async () => {
    if (!theme) return;
    const old = theme.background?.imageKey;
    try {
      await saveNow({ ...theme, background: null });
      setPhoto(null);
      if (old) await removeImage(old);
    } catch (e) {
      setError(errorText(e));
    }
  };

  /** Picks the main colors of a picture and saves them as the palette. */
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
      console.info('[Swatch] palette from', label, 'in', ms, 'ms', hexes);
      // Calendars keep their slot (color #2 stays color #2); roles are picked afresh.
      await saveNow({
        ...theme,
        palette: hexes,
        roles: deriveRoles(hexes),
        calendarColors: remapToPalette(theme.calendarColors, theme.palette, hexes),
      });
      setExtraction({
        hexes,
        shares: swatches.map((s) => s.share),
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
          <h2>Add a background photo</h2>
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
          readout={readout}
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
        extraction={extraction}
        hasBackground={hasPhoto}
        busy={extracting}
        onUseBackground={() => {
          if (photo) void extractPalette(photo.image.dataUrl, 'your background');
        }}
        onUsePicture={(file) => void extractPalette(file, file.name || 'your picture')}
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
      />
    </main>
  );
}

type EditorProps = {
  bg: Background;
  photo: Photo;
  readout: AutoReadout | null;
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
  readout,
  scheme,
  busy,
  onScheme,
  onEdit,
  onReplace,
  onRemove,
  onDrop,
}: EditorProps) {
  // The values auto readability picked on an open calendar tab, if they match these settings.
  const measured =
    readout &&
    readout.imageKey === photo.key &&
    readout.placement === bg.placement &&
    readout.scheme === scheme &&
    sameFocus(readout.focus, bg.focus)
      ? readout
      : null;
  const auto: Readability = measured ?? estimateReadability(bg, photo.image, photo.lum, scheme);
  const shown: Readability = bg.auto ? auto : { dim: bg.dim, blur: bg.blur };

  /** Moving a slider switches auto off and keeps the other value where it was. */
  const setManual = (patch: Partial<Readability>) =>
    onEdit({ dim: shown.dim, blur: shown.blur, ...patch, auto: false });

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
        <Preview bg={bg} image={photo.image} shown={shown} scheme={scheme} />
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

        <section className="card">
          <h2>Readability</h2>
          <label className="check">
            <input
              type="checkbox"
              checked={bg.auto}
              onChange={(e) =>
                onEdit(
                  e.target.checked
                    ? { auto: true }
                    : { dim: auto.dim, blur: auto.blur, auto: false },
                )
              }
            />
            Pick dim and blur for me
          </label>
          {bg.auto && (
            <p className="muted small">
              {measured
                ? `Measured on your open calendar (${scheme} mode).`
                : 'Estimated. Open Google Calendar to measure the real page.'}
            </p>
          )}
          <label className="slider">
            <span>
              Dim <output>{Math.round(shown.dim * 100)}%</output>
            </span>
            <input
              type="range"
              min={0}
              max={LIMITS.dimMax}
              step={0.01}
              value={shown.dim}
              onChange={(e) => setManual({ dim: Number(e.target.value) })}
            />
          </label>
          <label className="slider">
            <span>
              Blur <output>{shown.blur} px</output>
            </span>
            <input
              type="range"
              min={0}
              max={LIMITS.blurMax}
              step={1}
              value={shown.blur}
              onChange={(e) => setManual({ blur: Number(e.target.value) })}
            />
          </label>
        </section>
      </div>
    </div>
  );
}

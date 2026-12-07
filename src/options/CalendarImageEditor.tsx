/** One calendar's picture settings: upload or pick a recent picture, focal point, overlay, and sample events. */
import { useEffect, useRef, useState, type CSSProperties } from 'react';
import {
  autoOverlay,
  chipShowsImage,
  imageLook,
  IMAGE_TEXT_CONTRAST,
  overlayFor,
  patchRange,
  TEXT_CHOICES,
  TITLE_BAR,
  type StoredEventImage,
  type TitleOptions,
} from '../lib/eventImage';
import type { ChipSize } from '../lib/eventStyles';
import { loadEventImage } from '../lib/storage';
import { eventTitleShade } from '../lib/textColors';
import type { CalendarImage } from '../lib/theme';
import { FocusPicker } from './FocusPicker';

type Props = {
  /** The calendar's name (for labels). */
  label: string;
  /** The calendar's palette color: the overlay's tint. */
  tint: string;
  /** Layout, Event titles role and text style. */
  titleOptions: Omit<TitleOptions, 'text'>;
  value: CalendarImage | undefined;
  /** Picture keys, newest first. */
  recent: string[];
  busy: boolean;
  onUpload: (file: File) => void;
  onPick: (imageKey: string, image: StoredEventImage) => void;
  onChange: (patch: Partial<CalendarImage>) => void;
};

/** Loads pictures by key, keeping the ones already loaded. Keys not in storage map to null. */
function useImages(keys: string[]): Map<string, StoredEventImage | null> {
  const [images, setImages] = useState(() => new Map<string, StoredEventImage | null>());
  const wanted = keys.join('|');
  useEffect(() => {
    let cancelled = false;
    const missing = wanted.split('|').filter((k) => k && !images.has(k));
    if (missing.length === 0) return;
    Promise.all(missing.map(async (k) => [k, await loadEventImage(k)] as const)).then(
      (loaded) => {
        if (cancelled) return;
        setImages((prev) => {
          const next = new Map(prev);
          for (const [k, img] of loaded) next.set(k, img);
          return next;
        });
      },
      () => {},
    );
    return () => {
      cancelled = true;
    };
  }, [wanted, images]);
  return images;
}

const pct = (v: number) => `${Math.round(v * 100)}%`;

export function CalendarImageEditor({
  label,
  tint,
  titleOptions,
  value,
  recent,
  busy,
  onUpload,
  onPick,
  onChange,
}: Props) {
  const fileInput = useRef<HTMLInputElement>(null);
  const images = useImages(value ? [value.imageKey, ...recent] : recent);
  const img = value ? images.get(value.imageKey) : undefined;
  const others = recent.filter((k) => k !== value?.imageKey && images.get(k));
  // Looked for and not found (storage was cleared, for example).
  const missing = value ? images.get(value.imageKey) === null : false;

  const layout = titleOptions.layout ?? 'titlebar';
  const opts: TitleOptions = { ...titleOptions, text: value?.text };
  // Measured on the part of the picture chips show (the focal point decides the crop).
  const range = img && value ? patchRange(img, value.focus) : null;
  const overlay = range && value ? overlayFor(value, range, tint, opts) : 0;
  const look = range ? imageLook(range, tint, overlay, opts) : null;
  const auto = range ? autoOverlay(range, tint, opts) : null;
  const isAuto = value?.overlayAuto ?? true;
  const solidInk = eventTitleShade(
    tint,
    titleOptions.titles ?? { mode: 'auto' },
    titleOptions.style ?? 'tinted',
  ).color;

  const chipStyle = (size: ChipSize): CSSProperties => {
    if (!img || !value || !look) return {};
    if (!chipShowsImage(size, layout)) return { background: tint, color: solidInk };
    const veil = `color-mix(in srgb, ${tint} ${Math.round(overlay * 100)}%, transparent)`;
    const bar = `linear-gradient(${tint} 0 ${TITLE_BAR}, transparent ${TITLE_BAR}), `;
    return {
      backgroundImage: `${layout === 'titlebar' ? bar : ''}linear-gradient(${veil}, ${veil}), url("${img.dataUrl}")`,
      backgroundSize: 'cover',
      backgroundPosition: `${pct(value.focus[0])} ${pct(value.focus[1])}`,
      color: look.ink,
      textShadow: `0 0 1px ${look.shadow}`,
    };
  };

  return (
    <div className="cal-image">
      <input
        ref={fileInput}
        type="file"
        accept="image/*"
        hidden
        onChange={(e) => {
          const file = e.target.files?.[0];
          e.target.value = '';
          if (file) onUpload(file);
        }}
      />
      <div className="cal-image-pick">
        <button disabled={busy} onClick={() => fileInput.current?.click()}>
          {busy ? 'Working…' : value ? 'Upload another' : 'Upload a picture'}
        </button>
        {others.length > 0 && (
          <div className="recent" role="group" aria-label="Recent pictures">
            {others.map((k) => (
              <button
                key={k}
                className="recent-thumb"
                title="Use this picture"
                aria-label="Use this recent picture"
                style={{ backgroundImage: `url("${images.get(k)!.dataUrl}")` }}
                onClick={() => onPick(k, images.get(k)!)}
              />
            ))}
          </div>
        )}
      </div>

      {!value ? (
        <p className="muted small">
          Pick a picture for the events of {label}. Until then they keep their color.
        </p>
      ) : missing ? (
        <p className="muted small">
          Picture missing — upload again. Until then these events keep their color.
        </p>
      ) : !img || !look ? (
        <p className="muted small">Loading the picture…</p>
      ) : (
        <>
          <FocusPicker
            src={img.dataUrl}
            focus={value.focus}
            onChange={(focus) => onChange({ focus })}
            alt={`Picture for ${label}`}
          />
          <label className="slider">
            <span>
              Overlay <output>{pct(overlay)}</output>
              <em className={`mode${isAuto ? '' : ' manual'}`}>{isAuto ? 'Auto' : 'Manual'}</em>
            </span>
            <input
              type="range"
              min={0}
              max={1}
              step={0.01}
              value={overlay}
              onChange={(e) => onChange({ overlay: Number(e.target.value), overlayAuto: false })}
            />
          </label>
          <p className="muted small backing-note">
            {isAuto
              ? `Set for ${IMAGE_TEXT_CONTRAST}:1 title contrast on the part events show, in light and dark mode.`
              : look.contrast >= IMAGE_TEXT_CONTRAST
                ? `Titles read at ${look.contrast.toFixed(1)}:1.`
                : `Titles may be hard to read (${look.contrast.toFixed(1)}:1).`}
            {!isAuto && auto !== null && (
              <button
                className="link"
                onClick={() => onChange({ overlay: auto, overlayAuto: true })}
              >
                Reset to {IMAGE_TEXT_CONTRAST}:1
              </button>
            )}
          </p>
          <div className="backing-row">
            <span className="label">Text</span>
            <div className="segmented" role="group" aria-label={`Title color for ${label}`}>
              {TEXT_CHOICES.map((c) => (
                <button
                  key={c.value}
                  aria-pressed={value.text === c.value}
                  // An automatic overlay follows the text color, so titles stay at 4.5:1.
                  onClick={() => onChange({ text: c.value })}
                >
                  {c.label}
                </button>
              ))}
            </div>
          </div>
          <div className="cal-samples" aria-label="Sample events">
            <div className="sample-chip tall" style={chipStyle('tall')}>
              <b>Lecture</b>
              <span>10 – 11:30am</span>
            </div>
            <div className="sample-chip medium" style={chipStyle('medium')}>
              <b>Standup</b> 9 – 9:45am
            </div>
            <div className="sample-chip tiny" style={chipStyle('tiny')}>
              9am Office hours
            </div>
          </div>
          <p className="muted small">
            {layout === 'titlebar'
              ? 'Events under 45 minutes and month-view chips keep the plain color: there is no room for the title bar.'
              : 'Events under an hour and month-view chips keep the plain color: one small line over a picture is hard to read.'}
          </p>
        </>
      )}
    </div>
  );
}

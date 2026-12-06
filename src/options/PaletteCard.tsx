/**
 * The "Colors" card: pick colors from the background or another picture, then shape them with the
 * harmony engine (mode, mood, locks, reshuffle) and see whether they pass the readability rules.
 */
import { useRef, useState, type DragEvent } from 'react';
import { BLACK, WHITE, contrastRatio, hexToRgb } from '../lib/color';
import { lookAlikes, ruleBreaks, RULES, type Deficiency, type Seed } from '../lib/harmony';
import { HARMONY_MODES, MOODS, type HarmonyMode, type Mood } from '../lib/theme';

/** Details of the last extraction in this tab, for showing where the colors came from. */
export type Extraction = {
  /** The picture colors found, to tell whether the theme still uses them. */
  hexes: string[];
  source: string;
  /** Object URL of a separate picture (not the background), shown as a thumbnail. */
  thumb: string | null;
  ms: number;
};

const MODE_LABEL: Record<HarmonyMode, { label: string; hint: string }> = {
  match: { label: 'Match', hint: 'Closest to the picture' },
  analogous: { label: 'Analogous', hint: 'Neighboring hues, calm' },
  complementary: { label: 'Complementary', hint: 'One opposite accent, punchy' },
  triadic: { label: 'Triadic', hint: 'Three evenly spaced hues, playful' },
};
const MOOD_LABEL: Record<Mood, string> = {
  vivid: 'Vivid',
  muted: 'Muted',
  pastel: 'Pastel',
  dark: 'Dark',
};
const DEFICIENCY_LABEL: Record<Deficiency, string> = {
  deutan: 'deuteranopia (red-green)',
  protan: 'protanopia (red-green)',
  tritan: 'tritanopia (blue-yellow)',
};

type Props = {
  palette: string[];
  extracted: Seed[];
  extraction: Extraction | null;
  mode: HarmonyMode;
  mood: Mood;
  locked: number[];
  colorblindCheck: boolean;
  hasBackground: boolean;
  busy: boolean;
  onUseBackground: () => void;
  onUsePicture: (file: File) => void;
  onMode: (mode: HarmonyMode) => void;
  onMood: (mood: Mood) => void;
  onToggleLock: (index: number) => void;
  onReshuffle: () => void;
  onColorblindCheck: (on: boolean) => void;
};

/** Black or white, whichever reads better on `hex`. */
function inkFor(hex: string): string {
  const rgb = hexToRgb(hex) ?? WHITE;
  return contrastRatio(rgb, BLACK) >= contrastRatio(rgb, WHITE) ? '#000000' : '#ffffff';
}

export function PaletteCard(p: Props) {
  const { palette, extracted, extraction, locked, busy } = p;
  const fileInput = useRef<HTMLInputElement>(null);
  const [dragging, setDragging] = useState(false);
  const [copied, setCopied] = useState('');
  const current =
    extraction && extraction.hexes.join() === extracted.map((e) => e.hex).join()
      ? extraction
      : null;
  const breaks = ruleBreaks(palette);
  const confusions = p.colorblindCheck ? lookAlikes(palette) : [];

  const onDrop = (e: DragEvent) => {
    e.preventDefault();
    e.stopPropagation();
    setDragging(false);
    const file = e.dataTransfer.files[0];
    if (file) p.onUsePicture(file);
  };

  const copy = (hex: string) => {
    navigator.clipboard.writeText(hex).then(
      () => setCopied(hex),
      () => {},
    );
  };

  const n = (i: number) => `#${i + 1}`;

  return (
    <section
      className={`card palette-card${dragging ? ' is-dragging' : ''}`}
      onDragOver={(e) => {
        e.preventDefault();
        e.stopPropagation();
        setDragging(true);
      }}
      onDragLeave={() => setDragging(false)}
      onDrop={onDrop}
    >
      <div className="card-head">
        <h2>Colors</h2>
        <div className="row">
          <button
            disabled={busy || !p.hasBackground}
            title={p.hasBackground ? undefined : 'Add a background photo first'}
            onClick={p.onUseBackground}
          >
            Use my background
          </button>
          <button disabled={busy} onClick={() => fileInput.current?.click()}>
            Use another picture
          </button>
        </div>
      </div>
      <input
        ref={fileInput}
        type="file"
        accept="image/*"
        hidden
        onChange={(e) => {
          const file = e.target.files?.[0];
          e.target.value = '';
          if (file) p.onUsePicture(file);
        }}
      />

      {busy ? (
        <p className="muted small">Finding colors…</p>
      ) : palette.length === 0 ? (
        <p className="muted small">
          No colors yet. Pull them from your background, or from any picture (a moodboard, an
          outfit, a swatch screenshot). You can also drop a picture here; it is not kept.
        </p>
      ) : (
        <>
          {extracted.length > 0 && (
            <div className="from-picture">
              {current?.thumb && <img className="palette-thumb" src={current.thumb} alt="" />}
              <div>
                <p className="muted small">
                  From {current ? current.source : 'the picture'}, biggest area first
                  {current ? ` (found in ${current.ms} ms)` : ''}:
                </p>
                <div className="share-strip" aria-label="Main colors of the picture">
                  {extracted.map((e, i) => (
                    <i
                      key={`${e.hex}-${i}`}
                      title={`${e.hex} · ${Math.round(e.share * 100)}%`}
                      style={{ background: e.hex, flexGrow: Math.max(0.02, e.share) }}
                    />
                  ))}
                </div>
              </div>
            </div>
          )}

          <div className="harmony-controls">
            <div>
              <span className="label">Harmony</span>
              <div className="segmented" role="group" aria-label="Harmony">
                {HARMONY_MODES.map((m) => (
                  <button
                    key={m}
                    aria-pressed={p.mode === m}
                    title={MODE_LABEL[m].hint}
                    onClick={() => p.onMode(m)}
                  >
                    {MODE_LABEL[m].label}
                  </button>
                ))}
              </div>
            </div>
            <label className="slider mood">
              <span>
                Mood <output>{MOOD_LABEL[p.mood]}</output>
              </span>
              <input
                type="range"
                min={0}
                max={MOODS.length - 1}
                step={1}
                value={MOODS.indexOf(p.mood)}
                aria-valuetext={MOOD_LABEL[p.mood]}
                onChange={(e) => p.onMood(MOODS[Number(e.target.value)])}
              />
              <span className="ticks" aria-hidden="true">
                {MOODS.map((m) => (
                  <small key={m}>{MOOD_LABEL[m]}</small>
                ))}
              </span>
            </label>
          </div>

          <ul className="swatches">
            {palette.map((hex, i) => {
              const isLocked = locked.includes(i);
              return (
                <li key={`${hex}-${i}`}>
                  <button
                    className="swatch"
                    style={{ background: hex, color: inkFor(hex) }}
                    onClick={() => copy(hex)}
                    aria-label={`Copy ${hex}`}
                  >
                    <span className="slot">{n(i)}</span>
                    {copied === hex ? 'Copied' : hex.toUpperCase()}
                  </button>
                  <button
                    className={`lock${isLocked ? ' is-locked' : ''}`}
                    aria-pressed={isLocked}
                    onClick={() => p.onToggleLock(i)}
                  >
                    {isLocked ? 'Locked' : 'Lock'}
                  </button>
                </li>
              );
            })}
          </ul>

          <div className="row">
            <button onClick={p.onReshuffle}>Reshuffle{locked.length ? ' the rest' : ''}</button>
            <span className="muted small">
              Click a color to copy it. Locked colors stay when you reshuffle or change the mode.
            </span>
          </div>

          {breaks.length === 0 ? (
            <p className="rules ok small">
              Every color reads with white or dark text ({RULES.minContrast}:1) and no two look
              alike (ΔE ≥ {RULES.minDeltaE}).
            </p>
          ) : (
            <ul className="rules warn small">
              {breaks.map((b) => (
                <li key={b.kind === 'contrast' ? `c${b.index}` : `d${b.a}-${b.b}`}>
                  {b.kind === 'contrast'
                    ? `${n(b.index)} is hard to read text on (${b.ratio.toFixed(1)}:1). Unlock it or pick another.`
                    : `${n(b.a)} and ${n(b.b)} look alike (ΔE ${b.deltaE.toFixed(0)}). Unlock one of them.`}
                </li>
              ))}
            </ul>
          )}

          <label className="check">
            <input
              type="checkbox"
              checked={p.colorblindCheck}
              onChange={(e) => p.onColorblindCheck(e.target.checked)}
            />
            Check for colors that look alike with color blindness
          </label>
          {p.colorblindCheck &&
            (confusions.length === 0 ? (
              <p className="rules ok small">No look-alike pairs found.</p>
            ) : (
              <ul className="rules warn small">
                {confusions.map((c) => (
                  <li key={`${c.a}-${c.b}`}>
                    <i className="pair" style={{ background: palette[c.a] }} />
                    <i className="pair" style={{ background: palette[c.b] }} />
                    {n(c.a)} and {n(c.b)} may look alike with {DEFICIENCY_LABEL[c.type]}. Try
                    Reshuffle or another mood.
                  </li>
                ))}
              </ul>
            ))}
        </>
      )}
    </section>
  );
}

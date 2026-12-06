/** The "Colors" card: pick colors from the background or another picture, and show them with hex codes. */
import { useRef, useState, type DragEvent } from 'react';
import { BLACK, WHITE, contrastRatio, hexToRgb } from '../lib/color';

/** Details of the last extraction in this tab, for showing where the colors came from. */
export type Extraction = {
  hexes: string[];
  shares: number[];
  source: string;
  /** Object URL of a separate picture (not the background), shown as a thumbnail. */
  thumb: string | null;
  ms: number;
};

type Props = {
  palette: string[];
  extraction: Extraction | null;
  hasBackground: boolean;
  busy: boolean;
  onUseBackground: () => void;
  onUsePicture: (file: File) => void;
};

/** Black or white, whichever reads better on `hex`. */
function inkFor(hex: string): string {
  const rgb = hexToRgb(hex) ?? WHITE;
  return contrastRatio(rgb, BLACK) >= contrastRatio(rgb, WHITE) ? '#000000' : '#ffffff';
}

export function PaletteCard({
  palette,
  extraction,
  hasBackground,
  busy,
  onUseBackground,
  onUsePicture,
}: Props) {
  const fileInput = useRef<HTMLInputElement>(null);
  const [dragging, setDragging] = useState(false);
  const [copied, setCopied] = useState('');
  const current = extraction && extraction.hexes.join() === palette.join() ? extraction : null;

  const onDrop = (e: DragEvent) => {
    e.preventDefault();
    e.stopPropagation();
    setDragging(false);
    const file = e.dataTransfer.files[0];
    if (file) onUsePicture(file);
  };

  const copy = (hex: string) => {
    navigator.clipboard.writeText(hex).then(
      () => setCopied(hex),
      () => {},
    );
  };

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
            disabled={busy || !hasBackground}
            title={hasBackground ? undefined : 'Add a background photo first'}
            onClick={onUseBackground}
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
          if (file) onUsePicture(file);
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
          <p className="muted small">
            {current
              ? `${palette.length} main colors from ${current.source}, biggest area first (found in ${current.ms} ms).`
              : `${palette.length} saved colors.`}{' '}
            Click a color to copy its hex code.
          </p>
          <div className="palette-body">
            {current?.thumb && <img className="palette-thumb" src={current.thumb} alt="" />}
            <ul className="swatches">
              {palette.map((hex, i) => (
                <li key={`${hex}-${i}`}>
                  <button
                    className="swatch"
                    style={{ background: hex, color: inkFor(hex) }}
                    onClick={() => copy(hex)}
                    aria-label={`Copy ${hex}`}
                  >
                    {copied === hex ? 'Copied' : hex.toUpperCase()}
                  </button>
                  {current && (
                    <span className="share">
                      <i
                        style={{
                          width: `${Math.max(2, current.shares[i] * 100)}%`,
                          background: hex,
                        }}
                      />
                      {Math.round(current.shares[i] * 100)}%
                    </span>
                  )}
                </li>
              ))}
            </ul>
          </div>
        </>
      )}
    </section>
  );
}

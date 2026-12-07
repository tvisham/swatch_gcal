/**
 * The "Readability" card: a backing (color + opacity) under each page region so text stays
 * readable over the photo, plus blur. "Same for all regions" keeps the simple case to one slider.
 */
import { PHOTO_REGIONS, REGION_LABEL } from '../lib/backing';
import { LIMITS, REGIONS, type Background, type Backing, type Region } from '../lib/theme';

type Props = {
  bg: Background;
  palette: string[];
  /** Opacity and blur as drawn (auto values filled in). */
  shown: { blur: number; opacity: Record<Region, number> };
  /** True when the auto values were measured on an open calendar tab (not estimated). */
  measured: boolean;
  /** The region being edited (when regions are edited one by one). */
  region: Region;
  onRegion: (r: Region) => void;
  onEdit: (patch: Partial<Background>) => void;
  /** Label contrast per region with the backing as drawn; `hard`: manual veils under 4.5:1. */
  checks: { contrast: Record<Region, number>; hard: Region[] };
  /** Puts a region's backing (all of them with "Same for all") back to Auto. */
  onFix: (r: Region) => void;
};

const pct = (v: number) => `${Math.round(v * 100)}%`;

function HardBadge({ contrast, onFix }: { contrast: number; onFix: () => void }) {
  return (
    <span className="hard-badge" role="alert">
      Text hard to read ({contrast.toFixed(1)}:1)
      <button className="link" onClick={onFix}>
        Fix
      </button>
    </span>
  );
}

export function BackingCard({
  bg,
  palette,
  shown,
  measured,
  region,
  onRegion,
  onEdit,
  checks,
  onFix,
}: Props) {
  const visible = PHOTO_REGIONS[bg.placement];
  // With "same for all", edits go to every region; the first visible one stands for them.
  const current: Region = bg.backingSame ? (visible[0] ?? 'grid') : region;
  const b = bg.backing[current];

  const setBacking = (patch: Partial<Backing>) => {
    const next = { ...bg.backing };
    const targets = bg.backingSame ? REGIONS : [current];
    for (const r of targets) next[r] = { ...next[r], ...patch };
    onEdit({ backing: next });
  };

  const colorChoice = (value: string, label: string, swatch?: string) => (
    <button
      key={value}
      role="radio"
      aria-checked={b.color === value}
      className={`backing-color${value === 'auto' ? ' is-auto' : ''}`}
      style={swatch ? { background: swatch } : undefined}
      title={label}
      aria-label={label}
      onClick={() => setBacking({ color: value })}
    >
      {value === 'auto' ? 'Auto' : ''}
    </button>
  );
  const custom = b.color !== 'auto' && !palette.includes(b.color);

  return (
    <section className="card">
      <h2>Readability</h2>
      <p className="muted small">
        A backing sits between the photo and the page so text stays readable. 0% shows the photo
        fully; 100% is solid.
      </p>

      <label className="check">
        <input
          type="checkbox"
          checked={bg.backingSame}
          onChange={(e) => {
            if (e.target.checked) {
              // Everyone takes the backing of the region being edited.
              const all = Object.fromEntries(
                REGIONS.map((r) => [r, { ...bg.backing[current] }]),
              ) as Record<Region, Backing>;
              onEdit({ backingSame: true, backing: all });
            } else onEdit({ backingSame: false });
          }}
        />
        Same for all regions
      </label>

      {!bg.backingSame && (
        <div className="region-chips" role="tablist" aria-label="Region">
          {REGIONS.map((r) => {
            const on = visible.includes(r);
            return (
              <button
                key={r}
                role="tab"
                aria-selected={current === r}
                disabled={!on}
                title={on ? undefined : 'This placement keeps this part solid, so it has no photo'}
                onClick={() => onRegion(r)}
              >
                {REGION_LABEL[r]}
                {on && !bg.backing[r].auto && <i className="manual-dot" title="Manual" />}
                {on && checks.hard.includes(r) && (
                  <i
                    className="hard-dot"
                    title="Text hard to read"
                    aria-label="Text hard to read"
                  />
                )}
              </button>
            );
          })}
        </div>
      )}

      {checks.hard.includes(current) && (
        <HardBadge contrast={checks.contrast[current]} onFix={() => onFix(current)} />
      )}
      {bg.backingSame && checks.hard.length > 0 && !checks.hard.includes(current) && (
        <HardBadge
          contrast={Math.min(...checks.hard.map((r) => checks.contrast[r]))}
          onFix={() => onFix(checks.hard[0])}
        />
      )}

      <div className="backing-row">
        <span className="label">Color</span>
        <div className="backing-colors" role="radiogroup" aria-label="Backing color">
          {colorChoice('auto', 'A tone of your palette, on the far side from the text')}
          {palette.map((hex) => colorChoice(hex, hex, hex))}
          <label
            className={`backing-color custom${custom ? ' is-on' : ''}`}
            title="Pick any color"
            style={custom ? { background: b.color } : undefined}
          >
            <input
              type="color"
              value={custom ? b.color : '#ffffff'}
              aria-label="Custom backing color"
              onChange={(e) => setBacking({ color: e.target.value.toLowerCase() })}
            />
            {custom ? '' : '+'}
          </label>
        </div>
      </div>

      <label className="slider">
        <span>
          Opacity <output>{pct(shown.opacity[current])}</output>
          <em className={`mode${b.auto ? '' : ' manual'}`}>{b.auto ? 'Auto' : 'Manual'}</em>
        </span>
        <input
          type="range"
          min={0}
          max={1}
          step={0.01}
          value={shown.opacity[current]}
          onChange={(e) => setBacking({ opacity: Number(e.target.value), auto: false })}
        />
      </label>
      <p className="muted small backing-note">
        {b.auto
          ? measured
            ? 'Set for 4.5:1 with the text color in use, measured on your open calendar.'
            : 'Set for 4.5:1 with the text color in use (estimated; open Google Calendar to measure).'
          : 'You set this one.'}
        {!b.auto && (
          <button className="link" onClick={() => setBacking({ auto: true })}>
            Reset to auto
          </button>
        )}
      </p>

      <label className="slider">
        <span>
          Blur <output>{shown.blur} px</output>
          <em className={`mode${bg.blurAuto ? '' : ' manual'}`}>
            {bg.blurAuto ? 'Auto' : 'Manual'}
          </em>
        </span>
        <input
          type="range"
          min={0}
          max={LIMITS.blurMax}
          step={1}
          value={shown.blur}
          onChange={(e) => onEdit({ blur: Number(e.target.value), blurAuto: false })}
        />
      </label>
      {!bg.blurAuto && (
        <p className="muted small backing-note">
          <button className="link" onClick={() => onEdit({ blurAuto: true })}>
            Reset blur to auto
          </button>
        </p>
      )}
    </section>
  );
}

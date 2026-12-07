/**
 * The "Text and accents" card: a text style, label backdrops, each text role's color with a live
 * contrast badge ("Make readable", "Keep anyway"), and Check readability / Fix all for the open
 * calendar tab.
 */
import { useState } from 'react';
import { hexToRgb } from '../lib/color';
import type { Scheme } from '../lib/surface';
import type { CheckResult } from '../lib/readabilityScan';
import {
  backdropContrast,
  eventTitleShade,
  makeReadable,
  mergeBackdrops,
  resolveTextColors,
  ROLE_INFO,
  solidBackdrop,
  TEXT_STYLE_INFO,
  textHue,
  type Backdrop,
  type ResolvedText,
} from '../lib/textColors';
import {
  LABEL_BACKDROPS,
  TEXT_ROLES,
  TEXT_STYLES,
  type LabelBackdrops,
  type TextRole,
  type TextSetting,
  type Theme,
} from '../lib/theme';

type Props = {
  theme: Theme;
  /** What labels sit on (measured on the open tab when it matches the preview, else estimated). */
  backdrop: Backdrop;
  /** Event fills as drawn (for Event titles). */
  fills: string[];
  /** True when the backdrop was measured on an open calendar tab. */
  measured: boolean;
  /** Whether label backdrops are drawn now (Auto turns them on for busy photos). */
  backdropsOn: boolean | null;
  onEdit: (fn: (t: Theme) => Theme) => void;
  /** Light or dark mode, shared with the preview. */
  scheme: Scheme;
  onScheme: (s: Scheme) => void;
  check: { result: CheckResult | null; waiting: boolean; fixed: string[] | null };
  onCheck: () => void;
  onFixAll: () => void;
};

const BACKDROP_LABEL: Record<LabelBackdrops, string> = { auto: 'Auto', on: 'On', off: 'Off' };

const ratio = (c: number) => `${c.toFixed(1)}:1`;

function Badge({ r }: { r: Pick<ResolvedText, 'contrast' | 'target'> }) {
  const pass = r.contrast >= r.target;
  return (
    <span
      className={`tx-badge ${pass ? 'pass' : 'fail'}`}
      title={`Needs ${ratio(r.target)}`}
      aria-label={`${ratio(r.contrast)} contrast, ${pass ? 'passes' : 'fails'} (needs ${ratio(r.target)})`}
    >
      {ratio(r.contrast)} {pass ? '✓' : '✗'}
    </span>
  );
}

function RoleRow({
  role,
  r,
  setting,
  palette,
  backdrop,
  onSet,
}: {
  role: TextRole;
  r: ResolvedText;
  setting: TextSetting;
  palette: string[];
  backdrop: Backdrop;
  onSet: (s: TextSetting) => void;
}) {
  const info = ROLE_INFO[role];
  const manual = setting.mode === 'manual';
  const own = setting.color ?? r.auto.color;
  const rgb = hexToRgb(own);
  const ownContrast = rgb ? backdropContrast(rgb, backdrop) : 0;
  const fix = manual && ownContrast < info.target ? makeReadable(own, backdrop, info.target) : null;
  const custom = manual && !palette.includes(own);
  const pick = (hex: string) => onSet({ mode: 'manual', color: hex });

  return (
    <div className="tx-row">
      <div className="role-row">
        <span>
          <span className="tx-name">
            <i className="tx-swatch" style={{ background: r.color }} aria-hidden />
            {info.label}
            {r.kept && <i className="manual-dot warn" title="Kept although it is hard to read" />}
          </span>
          <small className="muted">{info.hint}</small>
        </span>
        <Badge r={r} />
        <div className="segmented" role="group" aria-label={`${info.label} color`}>
          <button aria-pressed={!manual} onClick={() => onSet({ mode: 'auto' })}>
            Auto
          </button>
          <button aria-pressed={manual} onClick={() => onSet({ mode: 'manual', color: own })}>
            Custom
          </button>
        </div>
      </div>
      {manual && (
        <div className="tx-pick">
          <div
            className="dot-choices"
            role="radiogroup"
            aria-label={`${info.label}: palette color`}
          >
            {palette.map((hex, i) => (
              <button
                key={`${hex}-${i}`}
                role="radio"
                aria-checked={own === hex}
                aria-label={hex}
                title={hex}
                className="dot"
                style={{ background: hex }}
                onClick={() => pick(hex)}
              />
            ))}
            <label
              className={`backing-color custom${custom ? ' is-on' : ''}`}
              title="Pick any color"
              style={custom ? { background: own } : undefined}
            >
              <input
                type="color"
                value={own}
                aria-label={`${info.label}: custom color`}
                onChange={(e) => pick(e.target.value.toLowerCase())}
              />
              {custom ? '' : '+'}
            </label>
          </div>
          {ownContrast < info.target && (
            <p className="small tx-warn">
              {r.kept
                ? `Kept at ${ratio(ownContrast)}: hard to read (needs ${ratio(info.target)}).`
                : `Not applied: ${own} is ${ratio(ownContrast)}, needs ${ratio(info.target)}. Showing Auto instead.`}
              {fix && (
                <button className="link tx-fix" onClick={() => pick(fix.color)}>
                  <i className="tx-swatch" style={{ background: own }} aria-hidden />→
                  <i className="tx-swatch" style={{ background: fix.color }} aria-hidden />
                  Make readable ({ratio(fix.contrast)})
                </button>
              )}
              {!r.kept && (
                <button
                  className="link"
                  onClick={() => onSet({ mode: 'manual', color: own, keepAnyway: true })}
                >
                  Keep anyway
                </button>
              )}
            </p>
          )}
        </div>
      )}
    </div>
  );
}

export function TextCard({
  theme,
  backdrop,
  fills,
  measured,
  backdropsOn,
  onEdit,
  scheme,
  onScheme,
  check,
  onCheck,
  onFixAll,
}: Props) {
  const [open, setOpen] = useState(false);
  const resolved = resolveTextColors(theme, backdrop);
  // Event titles sit on the calendar fills: automatic ones are worked out per calendar, a color
  // of your own has to read on all of them. The badge shows the worst calendar.
  const fillBackdrop = mergeBackdrops(
    fills.map((f) => solidBackdrop(hexToRgb(f) ?? { r: 255, g: 255, b: 255 })),
  );
  const perFill = (fills.length ? fills : [textHue(theme)]).map((f) =>
    eventTitleShade(f, theme.text.eventTitles, theme.textStyle),
  );
  const worstTitle = perFill.reduce((a, b) => (b.contrast < a.contrast ? b : a));
  const titles: ResolvedText = { ...worstTitle, color: perFill[0].color };
  const rows: Record<TextRole, { r: ResolvedText; backdrop: Backdrop }> = Object.fromEntries(
    TEXT_ROLES.map((role) =>
      role === 'eventTitles'
        ? [role, { r: titles, backdrop: fillBackdrop }]
        : [role, { r: resolved[role], backdrop }],
    ),
  ) as Record<TextRole, { r: ResolvedText; backdrop: Backdrop }>;
  const failing = TEXT_ROLES.filter((role) => rows[role].r.contrast < rows[role].r.target);
  const setRole = (role: TextRole, s: TextSetting) =>
    onEdit((t) => ({ ...t, text: { ...t.text, [role]: s } }));
  const result = check.result;

  return (
    <section className="card">
      <div className="card-head">
        <h2>Text and accents</h2>
        {failing.length > 0 && <span className="tx-badge fail">{failing.length} hard to read</span>}
        <div className="segmented" role="group" aria-label="Show for">
          {(['light', 'dark'] as const).map((s) => (
            <button key={s} aria-pressed={scheme === s} onClick={() => onScheme(s)}>
              {s === 'light' ? 'Light' : 'Dark'}
            </button>
          ))}
        </div>
      </div>
      <p className="muted small">
        Text keeps a hue from your palette and is shaded until it reads well on what is behind it.
        {measured
          ? ' Measured on your open calendar.'
          : ' Estimated; open Google Calendar to measure.'}
      </p>

      <div className="backing-row">
        <span className="label">Text style</span>
        <div className="choices compact" role="radiogroup" aria-label="Text style">
          {TEXT_STYLES.map((s) => (
            <label key={s} className={theme.textStyle === s ? 'is-selected' : undefined}>
              <input
                type="radio"
                name="text-style"
                checked={theme.textStyle === s}
                onChange={() => onEdit((t) => ({ ...t, textStyle: s }))}
              />
              <span>
                {TEXT_STYLE_INFO[s].label}
                <small className="muted">{TEXT_STYLE_INFO[s].hint}</small>
              </span>
            </label>
          ))}
        </div>
      </div>

      {theme.background && (
        <div className="backing-row">
          <span className="label">
            Label backdrops
            <small className="muted">
              {' '}
              Frosted pills behind labels over the photo.
              {theme.labelBackdrops === 'auto' && backdropsOn !== null
                ? backdropsOn
                  ? ' On now: the photo is busy.'
                  : ' Off now: the photo is calm.'
                : ''}
            </small>
          </span>
          <div className="segmented" role="group" aria-label="Label backdrops">
            {LABEL_BACKDROPS.map((v) => (
              <button
                key={v}
                aria-pressed={theme.labelBackdrops === v}
                onClick={() => onEdit((t) => ({ ...t, labelBackdrops: v }))}
              >
                {BACKDROP_LABEL[v]}
              </button>
            ))}
          </div>
        </div>
      )}

      <button className="link" aria-expanded={open} onClick={() => setOpen(!open)}>
        {open ? 'Hide colors' : 'Colors by role'}
      </button>
      {(open || failing.length > 0) && (
        <div className="role-list">
          {TEXT_ROLES.filter((role) => open || failing.includes(role)).map((role) => (
            <RoleRow
              key={role}
              role={role}
              r={rows[role].r}
              setting={theme.text[role]}
              palette={theme.palette}
              backdrop={rows[role].backdrop}
              onSet={(s) => setRole(role, s)}
            />
          ))}
        </div>
      )}

      <div className="card-head tx-check">
        <h3>Check readability</h3>
        <div className="row">
          <button disabled={check.waiting} onClick={onCheck}>
            {check.waiting ? 'Checking…' : 'Check readability'}
          </button>
          {result && result.failingCount > 0 && (
            <button className="primary" disabled={check.waiting} onClick={onFixAll}>
              Fix all
            </button>
          )}
        </div>
      </div>
      {check.waiting && (
        <p className="muted small">
          Looking at the Google Calendar tab in view. If nothing happens, switch to that tab for a
          moment.
        </p>
      )}
      {check.fixed && (
        <ul className="rules small" role="status">
          {check.fixed.length ? (
            check.fixed.map((c) => <li key={c}>{c}</li>)
          ) : (
            <li>Nothing to change.</li>
          )}
        </ul>
      )}
      {result && !check.waiting && (
        <>
          <p className="small" role="status">
            {result.failingCount === 0
              ? `All ${result.scanned} pieces of text read well (${result.scheme} mode).`
              : `${result.failingCount} of ${result.scanned} pieces of text are under target (${result.scheme} mode).`}
          </p>
          {result.failing.length > 0 && (
            <ul className="tx-results">
              {result.failing.map((i, n) => (
                <li key={n}>
                  <span
                    className="tx-sample"
                    style={{ color: i.color, background: i.bg === 'picture' ? '#8d7f84' : i.bg }}
                  >
                    {i.text}
                  </span>
                  <span className="muted small">
                    {i.where} ·{' '}
                    {i.role ? ROLE_INFO[i.role].label : "Google's own color (not themed)"}
                  </span>
                  <Badge r={i} />
                </li>
              ))}
            </ul>
          )}
        </>
      )}
    </section>
  );
}

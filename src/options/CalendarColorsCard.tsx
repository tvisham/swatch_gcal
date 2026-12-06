/** The "On your calendar" card: on/off switch, which palette color plays each role, and which palette color each calendar gets. */
import type { Mapping } from '../lib/assign';
import type { RoleKind, Roles } from '../lib/roles';

/** Google's names for its event colors, to label calendars that use them. */
const GOOGLE_NAMES: Record<string, string> = {
  '#d50000': 'Tomato',
  '#e67c73': 'Flamingo',
  '#f4511e': 'Tangerine',
  '#f6bf26': 'Banana',
  '#33b679': 'Sage',
  '#0b8043': 'Basil',
  '#039be5': 'Peacock',
  '#3f51b5': 'Blueberry',
  '#7986cb': 'Lavender',
  '#8e24aa': 'Grape',
  '#616161': 'Graphite',
};

const ROLE_INFO: { kind: RoleKind; label: string; hint: string }[] = [
  { kind: 'accent', label: 'Accent', hint: 'Today marker, selected day, buttons, links' },
  { kind: 'tint', label: 'Tint', hint: 'Page background around the calendar' },
  { kind: 'surface', label: 'Surface', hint: 'Panels; kept very light so text stays readable' },
];

type Props = {
  palette: string[];
  roles: Roles;
  mapping: Mapping;
  enabled: boolean;
  onEnabled: (on: boolean) => void;
  onRole: (kind: RoleKind, hex: string) => void;
  onAssign: (key: string, hex: string) => void;
  onShuffle: () => void;
};

function Choices({
  palette,
  value,
  label,
  onPick,
}: {
  palette: string[];
  value: string;
  label: string;
  onPick: (hex: string) => void;
}) {
  return (
    <div className="dot-choices" role="radiogroup" aria-label={label}>
      {palette.map((hex, i) => (
        <button
          key={`${hex}-${i}`}
          role="radio"
          aria-checked={hex === value}
          aria-label={hex}
          title={hex}
          className="dot"
          style={{ background: hex }}
          onClick={() => onPick(hex)}
        />
      ))}
    </div>
  );
}

export function CalendarColorsCard({
  palette,
  roles,
  mapping,
  enabled,
  onEnabled,
  onRole,
  onAssign,
  onShuffle,
}: Props) {
  const calendars = Object.keys(mapping).sort();
  return (
    <section className="card calendar-card">
      <div className="card-head">
        <h2>On your calendar</h2>
        <button className={enabled ? undefined : 'primary'} onClick={() => onEnabled(!enabled)}>
          {enabled ? 'Back to Google default' : 'Apply my theme'}
        </button>
      </div>

      {palette.length === 0 ? (
        <p className="muted small">Pick some colors above first.</p>
      ) : !enabled ? (
        <p className="muted small">
          Google Calendar looks as Google made it. Your colors are kept for when you switch back.
        </p>
      ) : (
        <>
          <h3>Roles</h3>
          <div className="role-list">
            {ROLE_INFO.map((r) => (
              <div className="role-row" key={r.kind}>
                <span>
                  {r.label}
                  <small className="muted">{r.hint}</small>
                </span>
                <Choices
                  palette={palette}
                  value={roles[r.kind]}
                  label={r.label}
                  onPick={(hex) => onRole(r.kind, hex)}
                />
              </div>
            ))}
          </div>

          <div className="card-head">
            <h3>Calendars</h3>
            <button disabled={calendars.length === 0} onClick={onShuffle}>
              Shuffle
            </button>
          </div>
          {calendars.length === 0 ? (
            <p className="muted small">
              Open Google Calendar: each calendar color there gets one of your colors automatically.
            </p>
          ) : (
            <>
              <p className="muted small">
                Left: the calendar's color in Google. You can also drag colors from the Swatch
                button on the calendar page.
              </p>
              <div className="role-list">
                {calendars.map((key) => (
                  <div className="role-row" key={key}>
                    <span className="google-color">
                      <i style={{ background: key }} />
                      {GOOGLE_NAMES[key] ?? key.toUpperCase()}
                    </span>
                    <Choices
                      palette={palette}
                      value={mapping[key]}
                      label={`Color for ${GOOGLE_NAMES[key] ?? key}`}
                      onPick={(hex) => onAssign(key, hex)}
                    />
                  </div>
                ))}
              </div>
            </>
          )}
        </>
      )}
    </section>
  );
}

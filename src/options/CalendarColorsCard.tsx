/**
 * The "On your calendar" card: on/off switch, which palette color plays each role, and for each
 * calendar either a palette color or a picture.
 */
import { useState } from 'react';
import type { Mapping } from '../lib/assign';
import {
  IMAGE_LAYOUTS,
  sameColorWarning,
  sharedColorGroups,
  type StoredEventImage,
  type TitleOptions,
} from '../lib/eventImage';
import type { RoleKind, Roles } from '../lib/roles';
import type { CalendarName } from '../lib/storage';
import type { CalendarImage, EventImageLayout } from '../lib/theme';
import { CalendarImageEditor } from './CalendarImageEditor';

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
  images: Record<string, CalendarImage>;
  /** Calendar names read from Google's sidebar. */
  names: CalendarName[];
  /** Event picture keys, newest first. */
  recent: string[];
  /** The calendar whose picture is being prepared. */
  busyKey: string | null;
  /** Back to color: drops the calendar's picture. */
  onUseColor: (key: string) => void;
  onUpload: (key: string, file: File) => void;
  onPickImage: (key: string, imageKey: string, image: StoredEventImage) => void;
  onImageChange: (key: string, patch: Partial<CalendarImage>) => void;
  /** How picture titles are colored (layout, Event titles role, text style). */
  titleOptions: Omit<TitleOptions, 'text'>;
  onImageLayout: (layout: EventImageLayout) => void;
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
  images,
  names,
  recent,
  busyKey,
  onUseColor,
  onUpload,
  onPickImage,
  onImageChange,
  titleOptions,
  onImageLayout,
}: Props) {
  const calendars = Object.keys(mapping).sort();
  // Calendars switched to Image that have no picture yet.
  const [opened, setOpened] = useState<string[]>([]);
  const isImage = (key: string) => key in images || opened.includes(key);
  const label = (key: string) => {
    const named = names.filter((n) => n.key === key).map((n) => n.name);
    return named.length ? named.join(', ') : (GOOGLE_NAMES[key] ?? key.toUpperCase());
  };
  const shared = sharedColorGroups(names).filter((g) => calendars.includes(g.key));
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
              {calendars.some(isImage) && (
                <div className="backing-row">
                  <span className="label">Pictures</span>
                  <div className="segmented" role="group" aria-label="Picture layout">
                    {IMAGE_LAYOUTS.map((l) => (
                      <button
                        key={l.value}
                        aria-pressed={titleOptions.layout === l.value}
                        title={l.hint}
                        onClick={() => onImageLayout(l.value)}
                      >
                        {l.label}
                      </button>
                    ))}
                  </div>
                </div>
              )}
              {shared.length > 0 && (
                <ul className="rules warn" role="note">
                  {shared.map((g) => (
                    <li key={g.key}>{sameColorWarning(g.names)}</li>
                  ))}
                </ul>
              )}
              <div className="role-list">
                {calendars.map((key) => (
                  <div className="cal-row" key={key}>
                    <div className="role-row">
                      <span className="google-color">
                        <i style={{ background: key }} />
                        {label(key)}
                      </span>
                      <div className="segmented" role="group" aria-label={`${label(key)} shows`}>
                        <button
                          aria-pressed={!isImage(key)}
                          onClick={() => {
                            setOpened((o) => o.filter((k) => k !== key));
                            if (key in images) onUseColor(key);
                          }}
                        >
                          Color
                        </button>
                        <button
                          aria-pressed={isImage(key)}
                          onClick={() => setOpened((o) => (o.includes(key) ? o : [...o, key]))}
                        >
                          Image
                        </button>
                      </div>
                    </div>
                    <Choices
                      palette={palette}
                      value={mapping[key]}
                      label={
                        isImage(key) ? `Overlay color for ${label(key)}` : `Color for ${label(key)}`
                      }
                      onPick={(hex) => onAssign(key, hex)}
                    />
                    {isImage(key) && (
                      <CalendarImageEditor
                        label={label(key)}
                        tint={mapping[key] ?? key}
                        titleOptions={titleOptions}
                        value={images[key]}
                        recent={recent}
                        busy={busyKey === key}
                        onUpload={(file) => onUpload(key, file)}
                        onPick={(imageKey, image) => onPickImage(key, imageKey, image)}
                        onChange={(patch) => onImageChange(key, patch)}
                      />
                    )}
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

/** Event style picker: five small live previews in the theme's colors, drawn with the same CSS the calendar page uses. */
import type { CSSProperties } from 'react';
import '../content/styles/events/pill.css';
import '../content/styles/events/outline.css';
import '../content/styles/events/frosted.css';
import '../content/styles/events/journal.css';
import { WHITE } from '../lib/color';
import { accentVars, EVENT_STYLE_INFO, eventVars, type EventVars } from '../lib/eventStyles';
import { EVENT_STYLES, type EventStyle } from '../lib/theme';

const asStyle = (v: EventVars): CSSProperties =>
  ({
    '--swatch-c': v.c,
    '--swatch-ink': v.ink,
    '--swatch-tone': v.tone,
    '--swatch-tone-ink': v.toneInk,
    '--swatch-line': v.line,
    '--swatch-glass': v.glass,
    '--swatch-glass-ink': v.glassInk,
  }) as CSSProperties;

type Props = {
  /** Two colors to show events in. */
  colors: [string, string];
  accent: string;
  value: EventStyle;
  onChange: (style: EventStyle) => void;
};

export function StylePicker({ colors, accent, value, onChange }: Props) {
  const page = {
    '--swatch-tint-surface': '#ffffff',
    ...accentVars(accent, WHITE),
  } as CSSProperties;
  const events = colors.map((c) => asStyle(eventVars(c, WHITE)));
  return (
    <div className="styles" role="radiogroup" aria-label="Event style">
      {EVENT_STYLES.map((s) => (
        <button
          key={s}
          role="radio"
          aria-checked={value === s}
          className="style-tile"
          title={EVENT_STYLE_INFO[s].hint}
          onClick={() => onChange(s)}
        >
          <span className="style-preview" data-swatch-style={s} style={page} aria-hidden="true">
            <span className="pv-today" data-swatch-today="">
              6
            </span>
            <span className="pv-ev" data-swatch-ev="" style={events[0]}>
              <b>Standup</b>
              <small>9–10</small>
            </span>
            <span className="pv-ev" data-swatch-ev="" style={events[1]}>
              <b>Lunch</b>
            </span>
          </span>
          <span className="style-name">{EVENT_STYLE_INFO[s].label}</span>
        </button>
      ))}
    </div>
  );
}

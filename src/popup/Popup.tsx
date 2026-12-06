/** The toolbar popup: what is showing, the on/off switch, Shuffle, and a way into the theme editor. */
import { useEffect, useState } from 'react';
import { shuffleColors } from '../lib/assign';
import {
  getActiveTheme,
  getEnabled,
  onStorageChange,
  patchActiveTheme,
  setEnabled,
} from '../lib/storage';
import type { Placement, Theme } from '../lib/theme';

const PLACEMENT_LABEL: Record<Placement, string> = {
  grid: 'behind the calendar area',
  page: 'behind the whole page',
  peek: 'peeking through empty slots',
  frame: 'framing the time grid',
};

export function Popup() {
  const [theme, setTheme] = useState<Theme | null>(null);
  const [enabled, setEnabledState] = useState(true);

  useEffect(() => {
    const load = () => {
      getActiveTheme().then(setTheme, () => {});
      getEnabled().then(setEnabledState, () => {});
    };
    load();
    return onStorageChange((kind) => {
      if (kind.theme || kind.enabled) load();
    });
  }, []);

  const bg = theme?.background;
  const palette = theme?.palette ?? [];
  const calendars = Object.keys(theme?.calendarColors ?? {}).length;

  const shuffle = () => {
    patchActiveTheme((t) => ({
      ...t,
      calendarColors: shuffleColors(Object.keys(t.calendarColors), t.palette, t.calendarColors),
    })).then(setTheme, () => {});
  };

  return (
    <main className="popup">
      <h1>Swatch</h1>
      <p>
        {!theme
          ? 'Loading…'
          : !enabled
            ? 'Off: Google Calendar looks as Google made it.'
            : bg?.imageKey
              ? `Background on, ${PLACEMENT_LABEL[bg.placement]}.`
              : 'No background yet.'}
      </p>
      {palette.length > 0 && (
        <ul className="dots" aria-label="Your colors">
          {palette.map((hex, i) => (
            <li key={`${hex}-${i}`} style={{ background: hex }} title={hex} />
          ))}
        </ul>
      )}
      {theme && (
        <div className="actions">
          {enabled && palette.length > 0 && (
            <button className="secondary" disabled={calendars === 0} onClick={shuffle}>
              Shuffle calendar colors
            </button>
          )}
          <button
            className={enabled ? 'secondary' : undefined}
            onClick={() => {
              setEnabledState(!enabled);
              setEnabled(!enabled).catch(() => setEnabledState(enabled));
            }}
          >
            {enabled ? 'Back to Google default' : 'Apply my theme'}
          </button>
        </div>
      )}
      <button onClick={() => chrome.runtime.openOptionsPage()}>Open theme editor</button>
    </main>
  );
}

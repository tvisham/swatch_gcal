/** The toolbar popup: switch between My themes, what is showing, the event style, the on/off switch, Shuffle, and a way into the theme editor. */
import { useEffect, useState } from 'react';
import { shuffleColors } from '../lib/assign';
import { EMPTY_LIBRARY, hasUnsavedChanges, type Library } from '../lib/library';
import { GOOGLE_EVENT_COLORS, effectiveRoles } from '../lib/roles';
import {
  applySavedTheme,
  getActiveTheme,
  getEnabled,
  loadLibrary,
  missingImages,
  onStorageChange,
  patchActiveTheme,
  setEnabled,
} from '../lib/storage';
import type { EventStyle, Placement, Theme } from '../lib/theme';
import { StylePicker } from './StylePicker';

const PLACEMENT_LABEL: Record<Placement, string> = {
  grid: 'behind the calendar area',
  page: 'behind the whole page',
  peek: 'peeking through empty slots',
  frame: 'framing the time grid',
};

export function Popup() {
  const [theme, setTheme] = useState<Theme | null>(null);
  const [enabled, setEnabledState] = useState(true);
  const [lib, setLib] = useState<Library>(EMPTY_LIBRARY);
  const [note, setNote] = useState('');

  useEffect(() => {
    const load = () => {
      getActiveTheme().then(setTheme, () => {});
      getEnabled().then(setEnabledState, () => {});
    };
    load();
    loadLibrary().then(setLib, () => {});
    return onStorageChange((kind) => {
      if (kind.theme || kind.enabled) load();
      if (kind.library) loadLibrary().then(setLib, () => {});
    });
  }, []);

  const dirty = theme ? hasUnsavedChanges(lib, theme) : false;

  const applyTheme = async (id: string) => {
    const name = lib.activeId ? lib.themes[lib.activeId]?.name : '';
    if (dirty && !window.confirm(`Discard the unsaved changes to "${name}"?`)) return;
    setNote('');
    const t = await applySavedTheme(id).catch(() => null);
    if (!t) return setNote('Could not apply that theme.');
    setTheme(t);
    setEnabledState(true);
    const missing = await missingImages(t);
    if (missing.photo) setNote('Photo missing — upload it again in the theme editor.');
    else if (missing.calendars.length)
      setNote('A calendar picture is missing — upload it again in the theme editor.');
  };

  const bg = theme?.background;
  const palette = theme?.palette ?? [];
  const calendars = Object.keys(theme?.calendarColors ?? {}).length;

  const shuffle = () => {
    patchActiveTheme((t) => ({
      ...t,
      calendarColors: shuffleColors(Object.keys(t.calendarColors), t.palette, t.calendarColors),
    })).then(setTheme, () => {});
  };

  const setStyle = (eventStyle: EventStyle) => {
    setTheme((t) => (t ? { ...t, eventStyle } : t));
    patchActiveTheme((t) => ({ ...t, eventStyle })).then(setTheme, () => {});
  };

  // Previews use the first two palette colors, or Google's own before there is a palette.
  const previewColors: [string, string] = [
    palette[0] ?? GOOGLE_EVENT_COLORS[6],
    palette[1] ?? GOOGLE_EVENT_COLORS[4],
  ];

  return (
    <main className="popup">
      <h1>Swatch</h1>
      {lib.order.length > 0 && (
        <section>
          <h2>My themes</h2>
          <div className="theme-switcher" role="group" aria-label="My themes">
            {lib.order.map((id) => {
              const saved = lib.themes[id];
              const active = lib.activeId === id;
              return (
                <button
                  key={id}
                  aria-pressed={active}
                  title={active && dirty ? `${saved.name} (unsaved changes)` : saved.name}
                  onClick={() => void applyTheme(id)}
                >
                  {saved.thumb && <img src={saved.thumb} alt="" />}
                  <span>
                    {saved.name}
                    {active && dirty ? ' •' : ''}
                  </span>
                </button>
              );
            })}
          </div>
          {note && <p className="muted">{note}</p>}
        </section>
      )}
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
      {theme && enabled && (
        <section>
          <h2>Event style</h2>
          <StylePicker
            colors={previewColors}
            accent={effectiveRoles(theme).accent}
            value={theme.eventStyle}
            onChange={setStyle}
          />
          {palette.length === 0 && (
            <p className="muted">Styles show on the calendar once you have picked colors.</p>
          )}
        </section>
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

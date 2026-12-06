import { useEffect, useState } from 'react';
import { getActiveTheme } from '../lib/storage';
import type { Placement, Theme } from '../lib/theme';

const PLACEMENT_LABEL: Record<Placement, string> = {
  grid: 'behind the calendar area',
  page: 'behind the whole page',
  peek: 'peeking through empty slots',
  frame: 'framing the time grid',
};

export function Popup() {
  const [theme, setTheme] = useState<Theme | null>(null);

  useEffect(() => {
    getActiveTheme().then(setTheme, () => {});
  }, []);

  const bg = theme?.background;
  const palette = theme?.palette ?? [];
  return (
    <main className="popup">
      <h1>Swatch</h1>
      <p>
        {!theme
          ? 'Loading…'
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
      <button onClick={() => chrome.runtime.openOptionsPage()}>Open theme editor</button>
    </main>
  );
}

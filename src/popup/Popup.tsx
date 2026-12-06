import { useEffect, useState } from 'react';
import { getActiveTheme } from '../lib/storage';
import type { Theme } from '../lib/theme';

const PLACEMENT_LABEL = {
  grid: 'behind the grid',
  page: 'behind the whole page',
  peek: 'peeking through empty slots',
};

export function Popup() {
  const [theme, setTheme] = useState<Theme | null>(null);

  useEffect(() => {
    getActiveTheme().then(setTheme, () => {});
  }, []);

  const bg = theme?.background;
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
      <button onClick={() => chrome.runtime.openOptionsPage()}>
        {bg?.imageKey ? 'Edit background' : 'Add a background'}
      </button>
    </main>
  );
}
